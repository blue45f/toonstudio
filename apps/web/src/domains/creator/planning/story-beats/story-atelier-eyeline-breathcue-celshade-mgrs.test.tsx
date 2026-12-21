// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  bakeCutAnimeCelShadeOnDevice,
  quantizeSymmetricNearestCelShadeRgba,
} from "./story-cel-shade-posterize-filter";
import {
  auditEyelineAndScreenDirection,
  exportEyelineShotReverseDiagramSvg,
  harmonizeEyelineReverseShotPairing,
} from "./story-eyeline-screen-direction-auditor";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  analyzeMovieBreathGroupPacing,
  compileMovieAudioCueIndexSheet,
  formatSecondsTo75FpsCueIndex,
} from "./story-movie-breath-pause-cue-master";
import {
  buildMovieTimelineFromDocument,
  totalMovieTimelineDurationSec,
  updateMovieClip,
} from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  exportStudioMgRsSettlementTsv,
  simulateStudioMgRsSettlement,
} from "./story-studio-mg-rs-settlement-simulator";
import { StoryContinuityAuditCard } from "./StoryContinuityAuditCard";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryMovieLipSyncExportButtons } from "./StoryMovieVisemeMonitorBadge";
import { StoryProductionScheduleCard } from "./StoryProductionScheduleCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: Eyeline Reverse-Shot Match, 75fps ADR Breath CUE, SNN 3-Band Cel Shade & 25-Ep MG/RS Settlement", () => {
  it("1) detects same-side conversational eyeline clashes & unpaired extreme angles, and harmonizes left/right reverse shots preserving dialogue", () => {
    const base = createPlotrDocumentFromTemplate("proj-eyeline", "rofan");
    const clashedDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        locationName: "대연회장",
        cameraSide: "left",
        dialogues: [
          {
            id: `dlg-${idx}`,
            speaker: idx % 2 === 0 ? "이벨린" : "카시안",
            text: idx % 2 === 0 ? "조건을 확인하세요." : "이미 서명했소.",
            kind: "speech",
          },
        ],
        blocking3d: {
          actors: [
            { id: "actor-a", labelKo: "이벨린", x: 110, z: 74 },
            { id: "actor-b", labelKo: "카시안", x: 250, z: 74 },
          ],
          cameraAzimuthDeg: -24,
          cameraElevationDeg: 28,
          focalLengthMm: 50,
          roomPreset: "room-studio",
        },
      })),
    };

    const before = auditEyelineAndScreenDirection(clashedDoc);
    expect(before.isEyelineClean).toBe(false);
    expect(before.sameSideDialogueClashCutIds.length).toBeGreaterThanOrEqual(1);
    expect(before.elevationMismatchCutIds.length).toBeGreaterThanOrEqual(1);

    const fixed = harmonizeEyelineReverseShotPairing(clashedDoc);
    expect(fixed.adjustedCutCount).toBeGreaterThanOrEqual(1);
    expect(fixed.afterReport.isEyelineClean).toBe(true);
    expect(fixed.afterReport.eyelineMatchScore).toBe(100);
    expect(fixed.nextDocument.cuts.map((c) => c.dialogues)).toEqual(
      clashedDoc.cuts.map((c) => c.dialogues),
    );

    const svg = exportEyelineShotReverseDiagramSvg("1화", fixed.nextDocument);
    expect(svg).toContain('data-generator="toonstudio-eyeline-match-svg"');
  });

  it("2) audits Korean ADR subglottal breath groups and compiles 75fps Red-Book Audio .cue index sheets with valid 00..74 frames", () => {
    expect(formatSecondsTo75FpsCueIndex(0)).toBe("00:00:00");
    expect(formatSecondsTo75FpsCueIndex(1.5)).toBe("00:01:38");
    expect(formatSecondsTo75FpsCueIndex(62.2)).toBe("01:02:15");

    const base = createPlotrDocumentFromTemplate("proj-breath", "rofan");
    const denseDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              dialogues: [
                {
                  id: "d-long",
                  speaker: "이벨린",
                  text: "오늘 밤 황실 감찰 기록과 북부 광산 계약서를 모두 공개하겠어요, 아무도 막을 수 없어요!",
                  kind: "speech",
                },
              ],
            }
          : c,
      ),
    };
    const baseTl = buildMovieTimelineFromDocument(denseDoc, 4);
    const shortTimeline = updateMovieClip(baseTl, baseTl.clips[0]!.id, {
      durationSec: 1.5,
    });
    const breath = analyzeMovieBreathGroupPacing(shortTimeline, denseDoc);
    expect(breath.breathlessClipIds.length).toBeGreaterThanOrEqual(1);
    expect(breath.recommendedExtraDurationSec).toBeGreaterThan(0);

    const cue = compileMovieAudioCueIndexSheet("1화 황실 담판", shortTimeline, {
      audioFileName: "ep1-master.wav",
      document: denseDoc,
    });
    expect(cue).toContain('FILE "ep1-master.wav" WAVE');
    expect(cue).toContain("TRACK 01 AUDIO");
    expect(cue).toMatch(/INDEX 01 \d{2}:\d{2}:\d{2}/u);
  });

  it("3) preserves crisp dark ink lineart while quantizing color fills into 3 SNN cel-shading bands", () => {
    const w = 36;
    const h = 36;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        if (x === 18) {
          pixels[p] = 18;
          pixels[p + 1] = 20;
          pixels[p + 2] = 24;
        } else if (x < 12) {
          pixels[p] = 74;
          pixels[p + 1] = 68;
          pixels[p + 2] = 88;
        } else if (x < 26) {
          pixels[p] = 164;
          pixels[p + 1] = 148;
          pixels[p + 2] = 152;
        } else {
          pixels[p] = 236;
          pixels[p + 1] = 228;
          pixels[p + 2] = 220;
        }
        pixels[p + 3] = 255;
      }
    }

    const res = quantizeSymmetricNearestCelShadeRgba({ width: w, height: h, pixels });
    expect(res.preservedInkPixels).toBe(h);
    expect(res.shadowBandPixels).toBeGreaterThan(0);
    expect(res.midtoneBandPixels).toBeGreaterThan(0);
    expect(res.highlightBandPixels).toBeGreaterThan(0);
    const inkIdx = (10 * w + 18) * 4;
    expect(res.buffer.pixels[inkIdx]).toBe(18);
    expect(res.buffer.pixels[inkIdx + 1]).toBe(20);

    const doc = createPlotrDocumentFromTemplate("proj-cel", "rofan");
    const baked = bakeCutAnimeCelShadeOnDevice(doc, doc.cuts[0]!.id, {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-snn-anime-cel-shade");
  });

  it("4) simulates 25-episode MG recoupment waterfall, RS crossover, 3.3% withholding tax, and verifies UI E2E + Master ZIP", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    const baseDoc = createPlotrDocumentFromTemplate("proj-mgrs", "rofan");
    const highReaderReport = simulateStudioMgRsSettlement(baseDoc, {
      mgPerEpisodeKrw: 1_200_000,
      initialPaidReaders: 9_000,
      paidPreviewPriceKrw: 300,
      creatorRsShareRatio: 0.65,
    });
    expect(highReaderReport.rows.length).toBe(25);
    expect(highReaderReport.rsCrossoverEpisode).toBe(1);
    expect(highReaderReport.rows[0]!.withholdingTax33Krw).toBe(
      Math.round(highReaderReport.rows[0]!.grossPayoutBeforeCostKrw * 0.033),
    );
    expect(exportStudioMgRsSettlementTsv(highReaderReport)).toContain(
      "withholding_tax_3_3_krw",
    );

    // 1) StoryContinuityAuditCard 실마운트
    let liveDoc: PlotrDocumentState = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((c, idx) => ({
        ...c,
        locationName: "서재",
        cameraSide: "right",
        dialogues: [
          {
            id: `u-${idx}`,
            speaker: idx % 2 === 0 ? "이벨린" : "카시안",
            text: "대사 유지 검증",
            kind: "speech",
          },
        ],
      })),
    };
    render(
      <StoryContinuityAuditCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-eyeline-match-badge").textContent).toContain("충돌");
    fireEvent.click(screen.getByTestId("story-harmonize-eyeline-btn"));
    expect(auditEyelineAndScreenDirection(liveDoc).isEyelineClean).toBe(true);
    fireEvent.click(screen.getByTestId("story-export-eyeline-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-eyeline-match\.svg$/u),
      expect.stringContaining("toonstudio-eyeline-match-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 2) StoryMovieLipSyncExportButtons 실마운트
    const tl = buildMovieTimelineFromDocument(baseDoc, 4);
    render(
      <StoryMovieLipSyncExportButtons
        projectTitle="1화 테스트"
        timeline={tl}
        document={baseDoc}
        totalSec={totalMovieTimelineDurationSec(tl)}
      />,
    );
    expect(screen.getByTestId("story-movie-breath-pacing-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-movie-export-dubbing-cue-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-dubbing-index\.cue$/u),
      expect.stringContaining("TRACK 01 AUDIO"),
      "text/plain;charset=utf-8",
    );
    cleanup();

    // 3) StoryCutRevisionDiffBar 실마운트
    let rasterRan = false;
    render(
      <StoryCutRevisionDiffBar
        document={baseDoc}
        cut={baseDoc.cuts[0]!}
        onRunRasterEdit={() => {
          rasterRan = true;
        }}
      />,
    );
    fireEvent.click(
      screen.getByTestId(`story-cut-bake-cel-shade-btn-${baseDoc.cuts[0]!.id}`),
    );
    expect(rasterRan).toBe(true);
    cleanup();

    // 4) StoryProductionScheduleCard 실마운트
    render(
      <StoryProductionScheduleCard
        document={baseDoc}
        onUpdateDocument={() => undefined}
      />,
    );
    expect(screen.getByTestId("story-mg-rs-crossover-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-export-mg-rs-tsv-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-mg-rs-settlement\.tsv$/u),
      expect.stringContaining("net_creator_takehome_krw"),
      "text/tab-separated-values;charset=utf-8",
    );

    const masterZip = buildEpisodeSubmissionMasterZip(baseDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("director/eyeline-shot-reverse-diagram.svg");
    expect(zipPaths).toContain("nle/episode-dubbing-index.cue");
    expect(zipPaths).toContain("schedule/studio-mg-rs-settlement.tsv");
  });

  it("5) enforces <= 450 line budget and zero raw hex / legacy color function / type-escape hygiene across all 9 modules", () => {
    const dir = resolve(import.meta.dirname ?? ".");
    const auditedFiles = [
      "story-eyeline-screen-direction-auditor.ts",
      "story-movie-breath-pause-cue-master.ts",
      "story-cel-shade-posterize-filter.ts",
      "story-studio-mg-rs-settlement-simulator.ts",
      "StoryContinuityAuditCard.tsx",
      "StoryMovieVisemeMonitorBadge.tsx",
      "StoryCutRevisionDiffBar.tsx",
      "StoryProductionScheduleCard.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of auditedFiles) {
      const src = readFileSync(resolve(dir, file), "utf8");
      expect(src.split("\n").length, `${file} <= 450 lines`).toBeLessThanOrEqual(450);
      expect(src, file).not.toContain("@ts-nocheck");
      expect(src, file).not.toContain("@ts-ignore");
      expect(src, file).not.toContain("eslint-disable");
      expect(src, file).not.toContain("transition-all");
      expect(src, file).not.toContain("localStorage");
      expect(src, file).not.toMatch(/:\s*any\b/u);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, file).not.toMatch(/\brgb\s*\(/u);
    }
    const selfSrc = readFileSync(
      resolve(dir, "story-atelier-eyeline-breathcue-celshade-mgrs.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
