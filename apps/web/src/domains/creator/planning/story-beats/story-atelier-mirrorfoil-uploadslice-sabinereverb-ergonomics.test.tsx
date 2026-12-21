// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoryMovieLipSyncExportButtons } from "./StoryMovieVisemeMonitorBadge";
import PlotrIdeaToWebtoonBar from "./StoryPremiseToWebtoonBar";
import { StoryProductionScheduleCard } from "./StoryProductionScheduleCard";
import { StoryVisualFormatCards } from "./StoryVisualFormatCards";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  exportPlatformUploadSlicePlanJson,
  planPlatformUploadSlicesAndBudget,
} from "./story-format-platform-upload-slice-planner";
import * as layeredExportMod from "./story-motion-and-layered-export";
import * as wavMod from "./story-movie-audio-wav";
import {
  analyzeMovieSabineRoomAcoustics,
  exportSabineRoomAcousticsJson,
  synthesizeSabineRoomReverbWavBytes,
} from "./story-movie-room-impulse-reverb-convolver";
import {
  buildMovieTimelineFromDocument,
  totalMovieTimelineDurationSec,
} from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  auditPremiseAntagonistMirrorFoil,
  exportAntagonistMirrorFoilJson,
  weaveAntagonistMirrorFoilIntoPremise,
} from "./story-premise-antagonist-mirror-foil-architect";
import {
  analyzeCreatorErgonomicSprints,
  exportCreatorErgonomicSprintTsv,
  relieveHeavyStrokeFatigueStreaks,
} from "./story-studio-ergonomic-rsi-pomodoro-planner";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: Antagonist Mirror Foil, Platform Upload Slices, Sabine Room Reverb & Creator Ergonomic Sprints", () => {
  it("1) detects passive one-sided premises and weaves antagonist thematic mirror counter-forces", () => {
    const passive = "비 오는 정원에 홀로 서 있는 주인공";
    const before = auditPremiseAntagonistMirrorFoil(passive);
    expect(before.needsAntagonistFoil).toBe(true);

    const woven = weaveAntagonistMirrorFoilIntoPremise(passive);
    expect(woven.enrichedPremise).toContain(passive);
    expect(woven.afterReport.needsAntagonistFoil).toBe(false);
    expect(woven.afterReport.mirrorSymmetryScore).toBeGreaterThan(before.mirrorSymmetryScore);
    expect(exportAntagonistMirrorFoilJson(woven.enrichedPremise)).toContain(
      "ToonStudio-Antagonist-Mirror-Foil-v1",
    );
  });

  it("2) plans 1280px vertical webtoon upload slices and synthesizes Sabine RT60 room reverb RIFF WAVE stems", () => {
    const webtoonPlan = planPlatformUploadSlicesAndBudget("webtoon", 10);
    expect(webtoonPlan.canvasWidthPx).toBe(800);
    expect(webtoonPlan.sliceMaxHeightPx).toBe(1280);
    expect(webtoonPlan.sliceCount).toBeGreaterThanOrEqual(11);
    expect(webtoonPlan.withinUploadBudget).toBe(true);
    expect(exportPlatformUploadSlicePlanJson("webtoon", 10)).toContain(
      "ToonStudio-Platform-Upload-Slice-Budget-v1",
    );

    const base = createPlotrDocumentFromTemplate("proj-sabine", "rofan");
    const hallDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        locationName: idx % 2 === 0 ? "황궁 대연회장" : "옥상 정원",
      })),
    };
    const tl = buildMovieTimelineFromDocument(hallDoc, 4);
    const acoustics = analyzeMovieSabineRoomAcoustics(tl, hallDoc);
    expect(acoustics.clipAcoustics[0]!.rt60Sec).toBeGreaterThan(
      acoustics.clipAcoustics[1]!.rt60Sec,
    );

    const reverb = synthesizeSabineRoomReverbWavBytes(tl, hallDoc, 8_000);
    expect(
      String.fromCharCode(
        reverb.wavBytes[0]!,
        reverb.wavBytes[1]!,
        reverb.wavBytes[2]!,
        reverb.wavBytes[3]!,
      ),
    ).toBe("RIFF");
    let maxAbs = 0;
    const dv = new DataView(
      reverb.wavBytes.buffer,
      reverb.wavBytes.byteOffset,
      reverb.wavBytes.byteLength,
    );
    for (let off = 44; off + 2 <= reverb.wavBytes.byteLength; off += 2) {
      const s = Math.abs(dv.getInt16(off, true));
      if (s > maxAbs) maxAbs = s;
    }
    expect(maxAbs).toBeGreaterThan(900);
    expect(exportSabineRoomAcousticsJson(hallDoc.title, tl, hallDoc)).toContain(
      "ToonStudio-Sabine-Room-Acoustics-v1",
    );
  });

  it("3) flags 3+ consecutive heavy pen-stroke drawing cuts and relieves wrist RSI streaks preserving dialogue", () => {
    const base = createPlotrDocumentFromTemplate("proj-rsi", "regression-hunter");
    const heavyDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c) => ({
        ...c,
        framingPreset: "full" as const,
        panelType: "establishing" as const,
        effectLine: "focus" as const,
        tensionScore: 72,
      })),
    };

    const before = analyzeCreatorErgonomicSprints(heavyDoc);
    expect(before.needsErgonomicRelief).toBe(true);
    expect(before.heavyStreakCutIds.length).toBeGreaterThanOrEqual(1);

    const originalDialogues = heavyDoc.cuts.map((c) => c.dialogues);
    const relieved = relieveHeavyStrokeFatigueStreaks(heavyDoc);
    expect(relieved.relievedCutCount).toBeGreaterThanOrEqual(1);
    expect(relieved.afterReport.needsErgonomicRelief).toBe(false);
    expect(relieved.nextDocument.cuts.map((c) => c.dialogues)).toEqual(originalDialogues);
    expect(exportCreatorErgonomicSprintTsv(relieved.afterReport)).toContain(
      "stroke_density_score",
    );
  });

  it("4) mounts all 4 UI surfaces end-to-end, packs Master Submission ZIP entries, and enforces <= 450L hygiene", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);
    const wavSpy = vi.spyOn(wavMod, "triggerStoryWavDownload").mockReturnValue(true);

    // 1) PlotrIdeaToWebtoonBar
    const { unmount: u1 } = render(
      <PlotrIdeaToWebtoonBar
        initialIdea="낡은 서재에서 편지를 읽는 소녀"
        cutCount={4}
        onGenerateFromIdea={() => undefined}
      />,
    );
    expect(screen.getByTestId("plotr-mirror-foil-badge").textContent).toContain("주동↔대립");
    fireEvent.click(screen.getByTestId("plotr-weave-mirror-foil-btn"));
    expect(screen.getByTestId("plotr-mirror-foil-badge").textContent).toContain("3/3축 확보");
    fireEvent.click(screen.getByTestId("plotr-export-mirror-foil-json-btn"));
    u1();

    // 2) StoryVisualFormatCards
    const { unmount: u2 } = render(
      <StoryVisualFormatCards
        activeFormat="webtoon"
        onSelectFormat={() => undefined}
        onSelectAudiencePreset={() => undefined}
      />,
    );
    expect(screen.getByTestId("story-upload-slice-budget-badge").textContent).toContain("1280px 분할");
    fireEvent.click(screen.getByTestId("story-export-upload-slices-json-btn"));
    u2();

    // 3) StoryMovieLipSyncExportButtons
    const baseDoc = createPlotrDocumentFromTemplate("proj-ui-i", "rofan");
    const tl = buildMovieTimelineFromDocument(baseDoc, 4);
    const { unmount: u3 } = render(
      <StoryMovieLipSyncExportButtons
        projectTitle="1화"
        timeline={tl}
        document={baseDoc}
        totalSec={totalMovieTimelineDurationSec(tl)}
      />,
    );
    expect(screen.getByTestId("story-movie-sabine-rt60-badge").textContent).toContain("RT60");
    fireEvent.click(screen.getByTestId("story-movie-export-sabine-reverb-wav-btn"));
    fireEvent.click(screen.getByTestId("story-movie-export-sabine-acoustics-json-btn"));
    expect(wavSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\.reverb\.wav$/u),
      expect.any(Uint8Array),
    );
    u3();

    // 4) StoryProductionScheduleCard
    let heavyDoc: PlotrDocumentState = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((c) => ({
        ...c,
        framingPreset: "full" as const,
        panelType: "establishing" as const,
        effectLine: "speed" as const,
        tensionScore: 70,
      })),
    };
    const { unmount: u4 } = render(
      <StoryProductionScheduleCard
        document={heavyDoc}
        onUpdateDocument={(updater) => {
          heavyDoc = updater(heavyDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-ergonomic-sprint-badge").textContent).toContain("고밀도 작화 연속");
    fireEvent.click(screen.getByTestId("story-relieve-ergonomic-streak-btn"));
    fireEvent.click(screen.getByTestId("story-export-ergonomic-sprint-tsv-btn"));
    expect(analyzeCreatorErgonomicSprints(heavyDoc).needsErgonomicRelief).toBe(false);
    expect(textSpy).toHaveBeenCalledTimes(4);
    u4();

    const masterZip = buildEpisodeSubmissionMasterZip(heavyDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("pitch/antagonist-mirror-foil-matrix.json");
    expect(zipPaths).toContain("manifest/platform-upload-slice-budget.json");
    expect(zipPaths).toContain("nle/episode-sabine-room-acoustics.json");
    expect(zipPaths).toContain("schedule/creator-ergonomic-sprint-plan.tsv");

    const dir = resolve(import.meta.dirname ?? ".");
    const auditedFiles = [
      "story-premise-antagonist-mirror-foil-architect.ts",
      "story-format-platform-upload-slice-planner.ts",
      "story-movie-room-impulse-reverb-convolver.ts",
      "story-studio-ergonomic-rsi-pomodoro-planner.ts",
      "StoryPremiseToWebtoonBar.tsx",
      "StoryVisualFormatCards.tsx",
      "StoryMovieVisemeMonitorBadge.tsx",
      "StoryProductionScheduleCard.tsx",
      "story-platform-submission-zip-catalog.ts",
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
      resolve(dir, "story-atelier-mirrorfoil-uploadslice-sabinereverb-ergonomics.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
