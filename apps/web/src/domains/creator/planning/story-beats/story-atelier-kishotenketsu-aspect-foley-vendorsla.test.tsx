// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  analyzeCrossFormatAspectConversions,
  exportCrossFormatSafeReticleSvg,
} from "./story-cross-format-safe-aspect-adapter";
import {
  exportFoleySpottingSheetTsv,
  extractFoleySpottingCues,
  synthesizeFoleyStemWavBytes,
} from "./story-foley-footstep-cloth-cue-synthesizer";
import * as layeredExportMod from "./story-motion-and-layered-export";
import * as wavMod from "./story-movie-audio-wav";
import {
  buildMovieTimelineFromDocument,
  totalMovieTimelineDurationSec,
} from "./story-movie-timeline";
import {
  auditVendorOutsourcingHandoffSpecs,
  backfillMissingVendorHandoffSpecs,
  exportVendorHandoffSlaJson,
} from "./story-outsourcing-vendor-sla-qc-scorecard";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  auditOneLinePremiseKishotenketsu,
  exportPremiseKishotenketsuBlueprintJson,
  sharpenOneLinePremiseWithTwist,
} from "./story-premise-kishotenketsu-hook-expander";
import { StoryMovieLipSyncExportButtons } from "./StoryMovieVisemeMonitorBadge";
import PlotrIdeaToWebtoonBar from "./StoryPremiseToWebtoonBar";
import { StoryProductionScheduleCard } from "./StoryProductionScheduleCard";
import { StoryVisualFormatCards } from "./StoryVisualFormatCards";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: Kishotenketsu Premise Expander, 6-Format Aspect Reticle, Procedural Foley Stem & Vendor Handoff SLA", () => {
  it("1) diagnoses 4-pillar Kishotenketsu density on one-line premises and sharpens missing pressure/twist/dilemma beats", () => {
    const vague = "정원에서 차를 마시는 영애";
    const before = auditOneLinePremiseKishotenketsu(vague);
    expect(before.presentBeatCount).toBeLessThan(3);
    expect(before.needsTwistSharpening).toBe(true);

    const sharpened = sharpenOneLinePremiseWithTwist(vague);
    expect(sharpened.sharpenedIdea).toContain("정원에서 차를 마시는 영애");
    expect(sharpened.afterAudit.presentBeatCount).toBe(4);
    expect(sharpened.afterAudit.needsTwistSharpening).toBe(false);
    expect(exportPremiseKishotenketsuBlueprintJson(sharpened.sharpenedIdea)).toContain(
      "ToonStudio-Kishotenketsu-4Cut-Seed-v1",
    );
  });

  it("2) computes symmetric 6x6 OSMU aspect retention matrix and synthesizes non-zero RIFF WAVE procedural foley stems", () => {
    const webtoonAspect = analyzeCrossFormatAspectConversions("webtoon");
    expect(webtoonAspect.conversions.length).toBe(6);
    const selfConv = webtoonAspect.conversions.find((c) => c.targetFormat === "webtoon")!;
    const dramaConv = webtoonAspect.conversions.find((c) => c.targetFormat === "ai-drama")!;
    expect(selfConv.retainedAreaPct).toBe(100);
    expect(dramaConv.retainedAreaPct).toBeLessThan(30);
    expect(exportCrossFormatSafeReticleSvg("webtoon")).toContain(
      'data-generator="toonstudio-aspect-reticle-svg"',
    );

    const doc = createPlotrDocumentFromTemplate("proj-foley", "rofan");
    const tl = buildMovieTimelineFromDocument(doc, 4);
    const cues = extractFoleySpottingCues(tl, doc);
    expect(cues.length).toBeGreaterThanOrEqual(tl.clips.length);

    const stem = synthesizeFoleyStemWavBytes(tl, doc, 8_000);
    expect(
      String.fromCharCode(
        stem.wavBytes[0]!,
        stem.wavBytes[1]!,
        stem.wavBytes[2]!,
        stem.wavBytes[3]!,
      ),
    ).toBe("RIFF");
    let peak = 0;
    const view = new DataView(
      stem.wavBytes.buffer,
      stem.wavBytes.byteOffset,
      stem.wavBytes.byteLength,
    );
    for (let off = 44; off + 2 <= stem.wavBytes.byteLength; off += 2) {
      const s = Math.abs(view.getInt16(off, true));
      if (s > peak) peak = s;
    }
    expect(peak).toBeGreaterThan(800);
    expect(exportFoleySpottingSheetTsv(cues)).toContain("foley_category");
  });

  it("3) audits 4-department external vendor handoff specs and backfills missing brief/lighting/location/asset defaults preserving dialogue", () => {
    const base = createPlotrDocumentFromTemplate("proj-sla", "rofan");
    const incomplete: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              compositionBrief: "",
              cameraShot: "",
              locationName: "",
              referencedAssetIds: [],
            }
          : c,
      ),
    };

    const before = auditVendorOutsourcingHandoffSpecs(incomplete);
    expect(before.isVendorHandoffClean).toBe(false);
    expect(before.gaps.length).toBeGreaterThanOrEqual(1);

    const backfilled = backfillMissingVendorHandoffSpecs(incomplete);
    expect(backfilled.patchedCutCount).toBeGreaterThanOrEqual(1);
    expect(backfilled.afterReport.isVendorHandoffClean).toBe(true);
    expect(backfilled.afterReport.handoffReadinessScore).toBe(100);
    expect(backfilled.nextDocument.cuts[0]!.dialogues).toEqual(
      incomplete.cuts[0]!.dialogues,
    );
    expect(exportVendorHandoffSlaJson(backfilled.nextDocument)).toContain(
      "ToonStudio-Vendor-Handoff-SLA-v1",
    );
  });

  it("4) mounts all 4 UI surfaces end-to-end and verifies Master Submission ZIP entries", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);
    const wavSpy = vi.spyOn(wavMod, "triggerStoryWavDownload").mockReturnValue(true);

    // 1) StoryPremiseToWebtoonBar
    render(
      <PlotrIdeaToWebtoonBar
        initialIdea="옥상에서 재회한 두 사람"
        cutCount={4}
        onGenerateFromIdea={() => undefined}
      />,
    );
    expect(screen.getByTestId("plotr-kishotenketsu-badge").textContent).toContain("기승전결");
    fireEvent.click(screen.getByTestId("plotr-sharpen-kishotenketsu-btn"));
    expect(screen.getByTestId("plotr-kishotenketsu-badge").textContent).toContain("4/4축 확보");
    fireEvent.click(screen.getByTestId("plotr-export-kishotenketsu-json-btn"));
    cleanup();

    // 2) StoryVisualFormatCards
    render(
      <StoryVisualFormatCards
        activeFormat="webtoon"
        onSelectFormat={() => undefined}
        onSelectAudiencePreset={() => undefined}
      />,
    );
    expect(screen.getByTestId("story-cross-format-aspect-badge").textContent).toContain("6매체");
    fireEvent.click(screen.getByTestId("story-export-aspect-reticle-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "cross-format-safe-reticle-webtoon.aspect-matrix.svg",
      expect.stringContaining("toonstudio-aspect-reticle-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 3) StoryMovieLipSyncExportButtons
    const baseDoc = createPlotrDocumentFromTemplate("proj-ui-e", "rofan");
    const tl = buildMovieTimelineFromDocument(baseDoc, 4);
    render(
      <StoryMovieLipSyncExportButtons
        projectTitle="1화"
        timeline={tl}
        document={baseDoc}
        totalSec={totalMovieTimelineDurationSec(tl)}
      />,
    );
    fireEvent.click(screen.getByTestId("story-movie-export-foley-wav-btn"));
    expect(wavSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\.foley\.wav$/u),
      expect.any(Uint8Array),
    );
    fireEvent.click(screen.getByTestId("story-movie-export-foley-tsv-btn"));
    cleanup();

    // 4) StoryProductionScheduleCard
    let slaDoc: PlotrDocumentState = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((c, idx) =>
        idx === 0 ? { ...c, compositionBrief: "", locationName: "", referencedAssetIds: [] } : c,
      ),
    };
    render(
      <StoryProductionScheduleCard
        document={slaDoc}
        onUpdateDocument={(updater) => {
          slaDoc = updater(slaDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-vendor-sla-badge").textContent).toContain("누락");
    fireEvent.click(screen.getByTestId("story-backfill-vendor-sla-btn"));
    expect(auditVendorOutsourcingHandoffSpecs(slaDoc).isVendorHandoffClean).toBe(true);
    fireEvent.click(screen.getByTestId("story-export-vendor-sla-json-btn"));

    const masterZip = buildEpisodeSubmissionMasterZip(slaDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("pitch/kishotenketsu-4cut-seed.json");
    expect(zipPaths).toContain("director/cross-format-aspect-safe-guide.svg");
    expect(zipPaths).toContain("nle/episode-foley-spotting-sheet.tsv");
    expect(zipPaths).toContain("schedule/vendor-handoff-sla-scorecard.json");
  });

  it("5) enforces <= 450 line budget and zero raw hex / legacy color function / type-escape hygiene", () => {
    const dir = resolve(import.meta.dirname ?? ".");
    const auditedFiles = [
      "story-premise-kishotenketsu-hook-expander.ts",
      "story-cross-format-safe-aspect-adapter.ts",
      "story-foley-footstep-cloth-cue-synthesizer.ts",
      "story-outsourcing-vendor-sla-qc-scorecard.ts",
      "story-platform-submission-zip-catalog.ts",
      "StoryPremiseToWebtoonBar.tsx",
      "StoryVisualFormatCards.tsx",
      "StoryMovieVisemeMonitorBadge.tsx",
      "StoryProductionScheduleCard.tsx",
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
      resolve(dir, "story-atelier-kishotenketsu-aspect-foley-vendorsla.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
