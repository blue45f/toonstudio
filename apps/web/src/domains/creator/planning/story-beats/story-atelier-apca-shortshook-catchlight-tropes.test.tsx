// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import PlotrScriptHelperDrawer from "./StoryBeatScriptHelperDrawer";
import { StoryCharacterBibleCardItem } from "./StoryCharacterBibleCardItem";
import { StoryCompliancePreflightBadge } from "./StoryCompliancePreflightBadge";
import { StoryMovieBpmSyncBar } from "./StoryMovieBpmSyncBar";
import { auditCharacterConsistencyAcrossCuts } from "./story-beat-character-sheet-model";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrCharacterPalette, PlotrDocumentState } from "./story-beat-types";
import {
  auditCharacterEyeCatchlight,
  exportCharacterEyeCatchlightSheetSvg,
  optimizeCharacterEyeCatchlightPalette,
} from "./story-character-gaze-pupil-catchlight-auditor";
import {
  analyzeGenreTropeFreshness,
  exportGenreTropeFreshnessJson,
  weaveGenreExpectationTwistIntoHelper,
} from "./story-genre-trope-subversion-freshness-planner";
import * as layeredExportMod from "./story-motion-and-layered-export";
import { buildMovieTimelineFromDocument } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  auditShortsFirst3SecAndLoopSeam,
  exportShortsFirst3SecLoopJson,
  optimizeShortsFirst3SecThumbStopAndLoop,
} from "./story-shorts-hook-retention-first3sec-director";
import {
  auditEpisodeBalloonApcaContrast,
  enforceBalloonWcagApcaContrast,
  exportBalloonApcaContrastJson,
} from "./story-wcag-apca-balloon-contrast-auditor";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: WCAG/APCA Balloon Contrast, Shorts First-3s Loop, Eye Catchlight & Genre Trope Freshness", () => {
  it("1) detects low-contrast unbubbled night/rain dialogue cuts and restores WCAG 2.2 AA / APCA Lc >= 75 readability preserving dialogue text", () => {
    const base = createPlotrDocumentFromTemplate("proj-apca", "thriller");
    const degraded: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              lightingMood: "neon-night",
              bubblesApplied: false,
            }
          : c,
      ),
    };

    const before = auditEpisodeBalloonApcaContrast(degraded);
    expect(before.isWcagApcaClean).toBe(false);
    expect(before.minWcagRatio).toBeLessThan(4.5);
    expect(before.minApcaLc).toBeLessThan(75);

    const originalDialogues = degraded.cuts.map((c) => c.dialogues);
    const fixed = enforceBalloonWcagApcaContrast(degraded);
    expect(fixed.patchedCutCount).toBeGreaterThanOrEqual(1);
    expect(fixed.afterReport.isWcagApcaClean).toBe(true);
    expect(fixed.afterReport.minWcagRatio).toBeGreaterThanOrEqual(7);
    expect(fixed.afterReport.minApcaLc).toBeGreaterThanOrEqual(80);
    expect(fixed.nextDocument.cuts.map((c) => c.dialogues)).toEqual(originalDialogues);
    expect(exportBalloonApcaContrastJson(fixed.nextDocument)).toContain(
      "ToonStudio-WCAG22-APCA-Balloon-Contrast-v1",
    );
  });

  it("2) audits promo-shorts first-3-second thumb-stop cut count & loop-seam zoom continuity and optimizes both", () => {
    const doc = createPlotrDocumentFromTemplate("proj-shorts", "regression-hunter");
    const baseTl = buildMovieTimelineFromDocument(doc, 4);
    const sluggishTl = {
      ...baseTl,
      clips: baseTl.clips.map((c, idx) =>
        idx === 0
          ? { ...c, durationSec: 3.8, cameraMotion: "zoom-in" as const, reversed: false }
          : idx === baseTl.clips.length - 1
            ? { ...c, cameraMotion: "zoom-in" as const, reversed: false }
            : c,
      ),
    };

    const before = auditShortsFirst3SecAndLoopSeam(sluggishTl);
    expect(before.first3SecClipCount).toBe(1);
    expect(before.loopSeamZoomGap).toBeGreaterThan(0.08);
    expect(before.isThumbStopAndLoopOptimal).toBe(false);

    const optimized = optimizeShortsFirst3SecThumbStopAndLoop(sluggishTl);
    expect(optimized.afterReport.first3SecClipCount).toBeGreaterThanOrEqual(2);
    expect(optimized.afterReport.loopSeamZoomGap).toBe(0);
    expect(optimized.afterReport.isThumbStopAndLoopOptimal).toBe(true);
    expect(exportShortsFirst3SecLoopJson(doc.title, optimized.timeline, doc)).toContain(
      "ToonStudio-Shorts-First3Sec-LoopSeam-v1",
    );
  });

  it("3) separates muddy pupil-iris lightness for eye catchlights and balances genre promise vs cliche fatigue", () => {
    const muddyPalette: PlotrCharacterPalette = {
      hairOklch: "oklch(0.24 0.04 260)",
      eyeOklch: "oklch(0.21 0.05 250)",
      outfitOklch: "oklch(0.36 0.09 250)",
      presetLabelKo: "심야 암흑",
    };
    const beforeEye = auditCharacterEyeCatchlight(muddyPalette);
    expect(beforeEye.isCatchlightVivid).toBe(false);

    const vividPalette = optimizeCharacterEyeCatchlightPalette(muddyPalette);
    expect(vividPalette.hairOklch).toBe(muddyPalette.hairOklch);
    expect(vividPalette.outfitOklch).toBe(muddyPalette.outfitOklch);
    const afterEye = auditCharacterEyeCatchlight(vividPalette);
    expect(afterEye.isCatchlightVivid).toBe(true);

    const doc = createPlotrDocumentFromTemplate("proj-eye-trope", "rofan");
    const profiles = auditCharacterConsistencyAcrossCuts(
      doc.assets,
      doc.cuts,
      doc.codexEntries,
    ).profiles;
    const svg = exportCharacterEyeCatchlightSheetSvg(profiles[0]!);
    expect(svg).toContain('data-generator="toonstudio-eye-catchlight-svg"');

    const clicheDoc: PlotrDocumentState = {
      ...doc,
      helper: {
        ...doc.helper,
        logline: "어느 날 갑자기 눈을 떠보니 황태자와 마주친다",
        worldSettingNote: "이유 없이 마법이 생기는 왕국",
      },
    };
    const beforeTrope = analyzeGenreTropeFreshness(clicheDoc);
    expect(beforeTrope.needsSubversionTwist).toBe(true);

    const woven = weaveGenreExpectationTwistIntoHelper(clicheDoc);
    expect(woven.afterReport.needsSubversionTwist).toBe(false);
    expect(woven.afterReport.hedonicFreshnessScore).toBeGreaterThan(
      beforeTrope.hedonicFreshnessScore,
    );
    expect(exportGenreTropeFreshnessJson(woven.nextDocument)).toContain(
      "ToonStudio-Genre-Trope-Freshness-Matrix-v1",
    );
  });

  it("4) mounts all 4 UI controls end-to-end, packs Master Submission ZIP entries, and enforces <= 450L hygiene", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    const baseDoc = createPlotrDocumentFromTemplate("proj-ui-g", "rofan");
    let apcaDoc: PlotrDocumentState = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((c, idx) =>
        idx === 0 ? { ...c, lightingMood: "neon-night", bubblesApplied: false } : c,
      ),
      helper: {
        ...baseDoc.helper,
        logline: "어느 날 갑자기 공작가에 초대받는다",
        worldSettingNote: "화려한 황궁",
      },
    };

    // 1) StoryCompliancePreflightBadge
    const { unmount: u1 } = render(
      <StoryCompliancePreflightBadge
        document={apcaDoc}
        onUpdateDocument={(updater) => {
          apcaDoc = updater(apcaDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-apca-contrast-badge").textContent).toContain("저대비");
    fireEvent.click(screen.getByTestId("story-enforce-apca-contrast-btn"));
    fireEvent.click(screen.getByTestId("story-export-apca-contrast-json-btn"));
    expect(auditEpisodeBalloonApcaContrast(apcaDoc).isWcagApcaClean).toBe(true);
    u1();

    // 2) StoryMovieBpmSyncBar
    let tl = buildMovieTimelineFromDocument(apcaDoc, 4);
    tl = {
      ...tl,
      clips: tl.clips.map((c, idx) =>
        idx === 0
          ? { ...c, durationSec: 3.6, cameraMotion: "zoom-in" as const, reversed: false }
          : idx === tl.clips.length - 1
            ? { ...c, cameraMotion: "zoom-in" as const, reversed: false }
            : c,
      ),
    };
    const { unmount: u2 } = render(
      <StoryMovieBpmSyncBar
        document={apcaDoc}
        timeline={tl}
        safeBaseName="ep1"
        onApplyTimeline={(nextTl) => {
          tl = nextTl;
        }}
      />,
    );
    expect(screen.getByTestId("story-movie-first3sec-badge").textContent).toContain("초동 3초");
    fireEvent.click(screen.getByTestId("story-movie-optimize-first3sec-loop-btn"));
    fireEvent.click(screen.getByTestId("story-movie-export-first3sec-json-btn"));
    expect(auditShortsFirst3SecAndLoopSeam(tl).isThumbStopAndLoopOptimal).toBe(true);
    u2();

    // 3) StoryCharacterBibleCardItem
    const baseProfile = auditCharacterConsistencyAcrossCuts(
      apcaDoc.assets,
      apcaDoc.cuts,
      apcaDoc.codexEntries,
    ).profiles[0]!;
    let updatedPalette: PlotrCharacterPalette = {
      ...baseProfile.palette,
      eyeOklch: "oklch(0.20 0.04 250)",
    };
    const { unmount: u3 } = render(
      <StoryCharacterBibleCardItem
        profile={{ ...baseProfile, palette: updatedPalette }}
        index={0}
        onSelectPalette={(_id, pal) => {
          updatedPalette = pal;
        }}
        onSelectExpression={() => undefined}
        onChangeProp={() => undefined}
        onChangeSilhouette={() => undefined}
        onLockTurnaroundSheet={() => null}
      />,
    );
    expect(
      screen.getByTestId(`plotr-char-catchlight-badge-${baseProfile.assetId}`).textContent,
    ).toContain("분리 보강 권장");
    fireEvent.click(screen.getByTestId(`plotr-char-catchlight-fix-btn-${baseProfile.assetId}`));
    fireEvent.click(screen.getByTestId(`plotr-char-catchlight-svg-btn-${baseProfile.assetId}`));
    expect(auditCharacterEyeCatchlight(updatedPalette).isCatchlightVivid).toBe(true);
    u3();

    // 4) PlotrScriptHelperDrawer
    const { unmount: u4 } = render(
      <PlotrScriptHelperDrawer
        document={apcaDoc}
        onUpdateDocument={(updater) => {
          apcaDoc = updater(apcaDoc);
        }}
        onGenerateDraft={() => undefined}
        onExtractCharacters={() => undefined}
      />,
    );
    expect(screen.getByTestId("story-trope-freshness-badge").textContent).toContain("클리셰 피로");
    fireEvent.click(screen.getByTestId("story-weave-trope-twist-btn"));
    fireEvent.click(screen.getByTestId("story-export-trope-matrix-json-btn"));
    expect(analyzeGenreTropeFreshness(apcaDoc).needsSubversionTwist).toBe(false);
    expect(textSpy).toHaveBeenCalledTimes(4);
    u4();

    const masterZip = buildEpisodeSubmissionMasterZip(apcaDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("accessibility/balloon-apca-contrast-audit.json");
    expect(zipPaths).toContain("nle/shorts-first3sec-loop-audit.json");
    expect(zipPaths).toContain("pitch/genre-trope-freshness-matrix.json");

    const dir = resolve(import.meta.dirname ?? ".");
    const auditedFiles = [
      "story-wcag-apca-balloon-contrast-auditor.ts",
      "story-shorts-hook-retention-first3sec-director.ts",
      "story-character-gaze-pupil-catchlight-auditor.ts",
      "story-genre-trope-subversion-freshness-planner.ts",
      "StoryCompliancePreflightBadge.tsx",
      "StoryMovieBpmSyncBar.tsx",
      "StoryCharacterBibleCardItem.tsx",
      "StoryBeatScriptHelperDrawer.tsx",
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
      resolve(dir, "story-atelier-apca-shortshook-catchlight-tropes.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
