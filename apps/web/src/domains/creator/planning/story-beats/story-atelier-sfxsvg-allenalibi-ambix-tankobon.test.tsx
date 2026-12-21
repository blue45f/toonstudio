// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyAllenIntervalRelation,
  exportAllenAlibiProofTableTsv,
  resolveEpisodeAlibiParadoxes,
  verifyEpisodeAllenAlibiTimeline,
} from "./story-allen-alibi-timeline-verifier";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  computeSn3dFirstOrderWeights,
  exportFoaAmbixSoundfieldRadarSvg,
  FOA_AMBIX_CHANNELS,
  synthesizeFoaAmbixTimelineWav,
} from "./story-foa-ambix-spatial-audio-synthesizer";
import * as layeredExportMod from "./story-motion-and-layered-export";
import * as wavExportMod from "./story-movie-audio-wav";
import {
  buildMovieTimelineFromDocument,
  totalMovieTimelineDurationSec,
} from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  auditEpisodeSfxLettering,
  exportEpisodeVectorSfxDecalSheetSvg,
  orchestrateEpisodeSfxLettering,
} from "./story-sfx-vector-lettering-composer";
import {
  exportTankobonCoverSpineWrapSvg,
  exportTankobonImpositionBlueprintJson,
  planTankobonImpositionAndSpine,
  prepareDocumentForTankobonPrint,
} from "./story-tankobon-imposition-spine-planner";
import { StoryContinuityAuditCard } from "./StoryContinuityAuditCard";
import { StoryMovieLipSyncExportButtons } from "./StoryMovieVisemeMonitorBadge";
import { StoryProductionScheduleCard } from "./StoryProductionScheduleCard";
import { StorySaccadeHeatmapCard } from "./StorySaccadeHeatmapCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 의성어 베지어 레터링 · Allen 구간 대수 알리바이 · 4채널 FOA AmbiX 공간 음향 · 단행본 16쪽 대첩 조판", () => {
  it("1) 한국어 의성어 베지어 벡터 컴파일러가 고긴장 무음 컷과 연속 중복 의성어를 대사 보존 조건으로 조율하고 순수 OKLCH .sfx.svg를 생성한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-sfx", "regression-hunter");
    const doc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        orderIndex: idx,
        tensionScore: idx < 3 ? 88 : 65,
        effectLine: idx === 0 ? "focus" : c.effectLine,
        sfxText: idx === 0 ? "" : idx === 1 || idx === 2 ? "쾅!" : c.sfxText,
      })),
    };

    const before = auditEpisodeSfxLettering(doc);
    expect(before.silentImpactCutNumbers).toContain(1);
    expect(before.monotonousRepeatCutNumbers).toContain(3);
    expect(before.needsSfxOrchestration).toBe(true);

    const orchestrated = orchestrateEpisodeSfxLettering(doc);
    expect(orchestrated.orchestratedCutCount).toBeGreaterThanOrEqual(2);
    expect(orchestrated.afterReport.silentImpactCutNumbers.length).toBe(0);
    expect(orchestrated.afterReport.monotonousRepeatCutNumbers.length).toBe(0);
    expect(
      orchestrated.nextDocument.cuts.map((c) => c.dialogues),
    ).toEqual(doc.cuts.map((c) => c.dialogues));

    const svg = exportEpisodeVectorSfxDecalSheetSvg(orchestrated.nextDocument);
    expect(svg).toContain('data-generator="toonstudio-sfx-vector-lettering-svg"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(svg).not.toMatch(/\brgb\s*\(/u);
  });

  it("2) Allen 구간 대수 알리바이 검증기가 13종 시간 관계를 판별하고 동일 인물 동시 이원 공간 점유 모순을 적발·보정한다", () => {
    expect(classifyAllenIntervalRelation(0, 10, 12, 20)).toBe("precedes");
    expect(classifyAllenIntervalRelation(0, 10, 10, 20)).toBe("meets");
    expect(classifyAllenIntervalRelation(0, 12, 8, 20)).toBe("overlaps");
    expect(classifyAllenIntervalRelation(4, 16, 4, 16)).toBe("equals");

    const base = createPlotrDocumentFromTemplate("proj-alibi", "thriller");
    const leadChar = base.assets.find((a) => a.category === "character")!;
    const paradoxDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.slice(0, 3).map((c, idx) => ({
        ...c,
        orderIndex: idx,
        referencedAssetIds: [leadChar.id],
        locationName: idx === 0 ? "북부 지하 심문실" : idx === 1 ? "황궁 옥상 시계탑" : "황궁 옥상 시계탑",
        actionSummary: idx === 1 ? "같은 시각 옥상 난간에서 종소리를 듣는다." : c.actionSummary,
        panelType: "normal",
        isFlashback: false,
      })),
    };

    const before = verifyEpisodeAllenAlibiTimeline(paradoxDoc);
    expect(before.alibiConsistent).toBe(false);
    expect(before.paradoxes.some((p) => p.kind === "bilocation-overlap")).toBe(true);

    const resolved = resolveEpisodeAlibiParadoxes(paradoxDoc);
    expect(resolved.resolvedCutCount).toBeGreaterThanOrEqual(1);
    expect(resolved.afterReport.alibiConsistent).toBe(true);
    expect(resolved.nextDocument.cuts.map((c) => c.dialogues)).toEqual(
      paradoxDoc.cuts.map((c) => c.dialogues),
    );

    const tsv = exportAllenAlibiProofTableTsv(resolved.afterReport);
    expect(tsv).toContain("컷번호\t인물\t장소\t시작(s)\t종료(s)\t회상여부\t알리바이판정");
    expect(tsv).toContain("정합(precedes)");
  });

  it("3) 1차 앰비소닉스(FOA AmbiX ACN/SN3D) 엔진이 4채널 16비트 PCM RIFF .ambix.wav와 360도 음장 레이더(.svg)를 합성한다", () => {
    const front = computeSn3dFirstOrderWeights(0, 0);
    expect(front).toEqual([1, 0, 0, 1]);
    const left = computeSn3dFirstOrderWeights(90, 0);
    expect(left[0]).toBe(1);
    expect(left[1]).toBeCloseTo(1, 4);
    expect(left[3]).toBeCloseTo(0, 4);

    const doc = createPlotrDocumentFromTemplate("proj-foa", "rofan");
    const timeline = buildMovieTimelineFromDocument(doc, 4);
    const res = synthesizeFoaAmbixTimelineWav(timeline, doc, 8_000);
    expect(res.wavBytes.byteLength).toBe(44 + res.totalFrames * FOA_AMBIX_CHANNELS * 2);

    const view = new DataView(res.wavBytes.buffer);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(4);
    expect(view.getUint32(24, true)).toBe(8_000);
    expect(view.getUint16(32, true)).toBe(8);
    expect(res.channelRmsSn3d[0]).toBeGreaterThan(0);

    const radarSvg = exportFoaAmbixSoundfieldRadarSvg(doc.title, res.clipCues);
    expect(radarSvg).toContain('data-generator="toonstudio-foa-ambix-radar-svg"');
    expect(radarSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("4) 단행본(B5) 16쪽 접지 대첩 조판기가 책등 두께·크리프 보정·미히라키 스프레드를 산출하고 마스터 ZIP에 전 산출물을 수록한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-tankobon", "rofan");
    const rawDoc: PlotrDocumentState = {
      ...base,
      panelBorderEnabled: false,
      panelBorderWidthPx: 0,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        orderIndex: idx,
        panelBorderEnabled: false,
        panelBorderWidthPx: 0,
        tensionScore: idx === 3 ? 92 : c.tensionScore,
        cameraSide: "center",
      })),
    };

    const before = planTankobonImpositionAndSpine(rawDoc, {
      trimSizeId: "b5-182x257",
      paperStockId: "cream-80g",
      episodesPerVolume: 12,
    });
    expect(before.volumePageCount % 16).toBe(0);
    expect(before.spineWidthMm).toBeGreaterThan(6);
    expect(before.signatureFolios.length).toBeGreaterThanOrEqual(4);
    expect(before.printReady).toBe(false);

    const prepared = prepareDocumentForTankobonPrint(rawDoc);
    expect(prepared.afterPlan.printReady).toBe(true);

    const coverSvg = exportTankobonCoverSpineWrapSvg(prepared.nextDocument, prepared.afterPlan);
    expect(coverSvg).toContain('data-generator="toonstudio-tankobon-cover-svg"');
    const json = JSON.parse(exportTankobonImpositionBlueprintJson(prepared.nextDocument)) as {
      standard: string;
      spineWidthMm: number;
    };
    expect(json.standard).toBe("ToonStudio-Tankobon-Imposition-16P");
    expect(json.spineWidthMm).toBe(prepared.afterPlan.spineWidthMm);

    const masterZip = buildEpisodeSubmissionMasterZip(prepared.nextDocument, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const paths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(paths).toContain("lettering/episode-vector-sfx-sheet.svg");
    expect(paths).toContain("director/allen-alibi-verification.tsv");
    expect(paths).toContain("nle/episode-soundfield-ambix-radar.svg");
    expect(paths).toContain("print/tankobon-cover-spine-template.svg");
    expect(paths).toContain("print/tankobon-imposition-plan.json");
  });

  it("5) 실마운트 UI E2E에서 의성어 시트·알리바이 보정·4채널 FOA AmbiX·단행본 칼선과 전 모듈 450줄 위생을 통과한다", () => {
    const textSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);
    const wavSpy = vi.spyOn(wavExportMod, "triggerStoryWavDownload").mockReturnValue(true);

    // 1) StorySaccadeHeatmapCard
    let liveDoc: PlotrDocumentState = createPlotrDocumentFromTemplate("proj-ui-all", "thriller");
    const leadChar = liveDoc.assets.find((a) => a.category === "character")!;
    liveDoc = {
      ...liveDoc,
      panelBorderEnabled: false,
      panelBorderWidthPx: 0,
      cuts: liveDoc.cuts.map((c, idx) => ({
        ...c,
        orderIndex: idx,
        tensionScore: 86,
        sfxText: idx === 0 ? "" : c.sfxText,
        panelBorderEnabled: false,
        panelBorderWidthPx: 0,
        referencedAssetIds: [leadChar.id],
        locationName: idx === 0 ? "지하 연구소" : idx === 1 ? "북부 성탑" : c.locationName,
        actionSummary: idx === 1 ? "동시에 성탑 창문을 연다." : c.actionSummary,
        isFlashback: false,
      })),
    };

    render(
      <StorySaccadeHeatmapCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-sfx-lettering-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-orchestrate-sfx-lettering-btn"));
    expect(liveDoc.cuts[0]!.sfxText.trim().length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId("story-export-sfx-decal-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-vector-sfx-sheet\.sfx\.svg$/u),
      expect.stringContaining("toonstudio-sfx-vector-lettering-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 2) StoryContinuityAuditCard
    render(
      <StoryContinuityAuditCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-allen-alibi-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-resolve-allen-alibi-btn"));
    expect(verifyEpisodeAllenAlibiTimeline(liveDoc).alibiConsistent).toBe(true);
    fireEvent.click(screen.getByTestId("story-export-allen-alibi-tsv-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-allen-alibi\.alibi\.tsv$/u),
      expect.stringContaining("알리바이판정"),
      "text/tab-separated-values;charset=utf-8",
    );
    cleanup();

    // 3) StoryMovieLipSyncExportButtons
    const timeline = buildMovieTimelineFromDocument(liveDoc, 4);
    const totalSec = totalMovieTimelineDurationSec(timeline);
    render(
      <StoryMovieLipSyncExportButtons
        projectTitle={liveDoc.title}
        timeline={timeline}
        document={liveDoc}
        totalSec={totalSec}
      />,
    );
    fireEvent.click(screen.getByTestId("story-movie-export-ambix-wav-btn"));
    expect(wavSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-foa-spatial\.ambix\.wav$/u),
      expect.any(Uint8Array),
    );
    fireEvent.click(screen.getByTestId("story-movie-export-ambix-radar-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-foa-soundfield-radar\.svg$/u),
      expect.stringContaining("toonstudio-foa-ambix-radar-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 4) StoryProductionScheduleCard
    render(
      <StoryProductionScheduleCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-tankobon-spine-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-prepare-tankobon-bleed-btn"));
    expect(planTankobonImpositionAndSpine(liveDoc).printReady).toBe(true);
    fireEvent.click(screen.getByTestId("story-export-tankobon-cover-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-tankobon-cover\.cover-template\.svg$/u),
      expect.stringContaining("toonstudio-tankobon-cover-svg"),
      "image/svg+xml;charset=utf-8",
    );
    fireEvent.click(screen.getByTestId("story-export-tankobon-imposition-json-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-tankobon-16p\.imposition\.json$/u),
      expect.stringContaining("ToonStudio-Tankobon-Imposition-16P"),
      "application/json;charset=utf-8",
    );

    const auditedFiles450 = [
      "story-sfx-vector-lettering-composer.ts",
      "story-allen-alibi-timeline-verifier.ts",
      "story-foa-ambix-spatial-audio-synthesizer.ts",
      "story-tankobon-imposition-spine-planner.ts",
      "StorySaccadeHeatmapCard.tsx",
      "StoryContinuityAuditCard.tsx",
      "StoryMovieVisemeMonitorBadge.tsx",
      "StoryProductionScheduleCard.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of auditedFiles450) {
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
      resolve(__dirname, "story-atelier-sfxsvg-allenalibi-ambix-tankobon.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
