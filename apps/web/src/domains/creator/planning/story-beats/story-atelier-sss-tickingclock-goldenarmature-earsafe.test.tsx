// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlotrVisualCutPreviewCard } from "./StoryBeatVisualCutPreviewCard";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryMovieLiveStage } from "./StoryMovieLiveStage";
import { PlotrIdeaToWebtoonBar } from "./StoryPremiseToWebtoonBar";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import {
  auditCutGoldenSpiralArmature,
  exportCutGoldenArmatureSvg,
} from "./story-cut-golden-spiral-armature-composer";
import {
  bakeCutSubsurfaceSkinScatterOnDevice,
  renderSubsurfaceSkinScatterRgba,
} from "./story-cut-subsurface-skin-scatter-filter";
import * as layeredExportMod from "./story-motion-and-layered-export";
import * as movieAudioWavMod from "./story-movie-audio-wav";
import {
  analyzeAndLimitEarFatigueWav,
  exportEarFatigueSafetyJson,
} from "./story-movie-headphone-ear-fatigue-limiter";
import type { StoryMovieTimelineState } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  auditPremiseTickingClockStakes,
  exportTickingClockStakesJson,
  injectTickingClockStakesIntoPremise,
} from "./story-premise-ticking-clock-stakes-architect";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: Subsurface Skin-Scatter, Ticking-Clock Stakes, Golden-Spiral Armature & Headphone Ear-Fatigue Limiter", () => {
  it("1) scatters warm red-dominant subsurface light across shadow terminators while protecting dark linework and pure white balloons", () => {
    const w = 32;
    const h = 32;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4;
        if (x < 4) {
          // dark ink linework
          pixels[idx] = 18;
          pixels[idx + 1] = 18;
          pixels[idx + 2] = 20;
        } else if (x < 16) {
          // shadow terminator midtone
          pixels[idx] = 122;
          pixels[idx + 1] = 98;
          pixels[idx + 2] = 92;
        } else {
          // lit skin
          pixels[idx] = 228;
          pixels[idx + 1] = 198;
          pixels[idx + 2] = 184;
        }
        pixels[idx + 3] = 255;
      }
    }

    const res = renderSubsurfaceSkinScatterRgba({ width: w, height: h, pixels });
    expect(res.protectedLineOrBalloonPixels).toBeGreaterThan(80);
    expect(res.scatteredTerminatorPixels).toBeGreaterThan(30);

    // ink line pixel unchanged
    expect(res.buffer.pixels[0]).toBe(18);
    // boundary terminator pixel warm red lift >= blue lift
    const termIdx = (16 * w + 15) * 4;
    const dR = (res.buffer.pixels[termIdx] ?? 0) - (pixels[termIdx] ?? 0);
    const dB = (res.buffer.pixels[termIdx + 2] ?? 0) - (pixels[termIdx + 2] ?? 0);
    expect(dR).toBeGreaterThan(dB);
  });

  it("2) audits ticking-clock deadline & irreversible forfeit stakes and escalates flat premises", () => {
    const flat = "폐교 도서관에서 낯선 일기장을 주웠다";
    const before = auditPremiseTickingClockStakes(flat);
    expect(before.urgencyScore).toBeLessThan(30);

    const escalated = injectTickingClockStakesIntoPremise(flat);
    expect(escalated.afterReport.hasTickingClockDeadline).toBe(true);
    expect(escalated.afterReport.hasIrreversibleForfeit).toBe(true);
    expect(escalated.afterReport.urgencyScore).toBe(100);
    expect(exportTickingClockStakesJson(escalated.escalatedPremise)).toContain(
      "toonstudio.ticking-clock-stakes-blueprint/1.0",
    );
  });

  it("3) computes Fibonacci golden-spiral (phi = 1.618) focal alignment and exports OKLCH armature SVG", () => {
    const doc = createPlotrDocumentFromTemplate("proj-phi", "rofan");
    const cut = doc.cuts[0]!;
    const audit = auditCutGoldenSpiralArmature(cut);
    expect(audit.harmonyScore).toBeGreaterThanOrEqual(45);
    expect(audit.harmonyScore).toBeLessThanOrEqual(100);

    const svg = exportCutGoldenArmatureSvg(cut);
    expect(svg).toContain('data-generator="toonstudio-golden-spiral-armature-svg"');
    expect(svg).toContain("<polyline");
    expect(svg).toContain("oklch(");
  });

  it("4) applies 3.4kHz RBJ ear-canal de-harsh notch & soft-knee crest limiter for mobile headphone safety", () => {
    const timeline: StoryMovieTimelineState = {
      aspectRatio: "9:16",
      globalSubtitles: [],
      clips: [
        {
          id: "ef-1",
          sourceCutId: "c1",
          labelKo: "충격음",
          durationSec: 0.7,
          speed: 1,
          reversed: false,
          fadeIn: false,
          fadeOut: false,
          cameraMotion: "shake",
          sfxPresetId: "impact",
          cutSubtitleKo: "조심해!",
        },
      ],
    };

    const limited = analyzeAndLimitEarFatigueWav(timeline, 11_025);
    expect(String.fromCharCode(...limited.safeWavBytes.slice(0, 4))).toBe("RIFF");
    expect(limited.report.peakDbFs).toBeLessThanOrEqual(-1.0);
    expect(limited.report.comfortScore).toBeGreaterThanOrEqual(60);
    expect(exportEarFatigueSafetyJson("이어폰 테스트", timeline)).toContain(
      "toonstudio.headphone-ear-fatigue-safety/1.0",
    );
  });

  it("5) mounts all 4 UI surfaces end-to-end, packs Master Submission ZIP entries, and enforces line-count & color hygiene", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);
    const wavSpy = vi
      .spyOn(movieAudioWavMod, "triggerStoryWavDownload")
      .mockReturnValue(true);

    let doc = createPlotrDocumentFromTemplate("proj-ui-m", "rofan");
    const firstCut = doc.cuts[0]!;
    const tinyBuf = {
      width: 24,
      height: 24,
      pixels: new Uint8Array(24 * 24 * 4).fill(150),
    };

    // 1) StoryCutRevisionDiffBar
    const { unmount: u1 } = render(
      <StoryCutRevisionDiffBar
        document={doc}
        cut={firstCut}
        onRunRasterEdit={(updater) => {
          doc = updater(doc, tinyBuf);
        }}
      />,
    );
    fireEvent.click(screen.getByTestId(`story-cut-bake-sss-scatter-btn-${firstCut.id}`));
    expect(doc.cuts[0]?.generatedImage?.model).toBe("local-subsurface-skin-scatter");
    const direct = bakeCutSubsurfaceSkinScatterOnDevice(doc, firstCut.id, tinyBuf);
    expect(direct.cuts[0]?.renderReady).toBe(true);
    u1();

    // 2) PlotrIdeaToWebtoonBar
    const { unmount: u2 } = render(
      <PlotrIdeaToWebtoonBar
        initialIdea="심야 열차에서 낯선 편지를 받았다"
        cutCount={4}
        onGenerateFromIdea={() => undefined}
      />,
    );
    expect(screen.getByTestId("plotr-ticking-clock-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("plotr-inject-ticking-clock-btn"));
    fireEvent.click(screen.getByTestId("plotr-export-ticking-clock-json-btn"));
    u2();

    // 3) PlotrVisualCutPreviewCard
    const { unmount: u3 } = render(
      <PlotrVisualCutPreviewCard
        cut={firstCut}
        worldSettingNote=""
        docMood="로맨스"
        characterProfiles={[]}
        hasReverseShotWarning={false}
        onChangeFraming={() => undefined}
        onChangeLightingMood={() => undefined}
      />,
    );
    expect(screen.getByTestId(`story-cut-golden-armature-badge-${firstCut.id}`).textContent).toContain(
      "황금 나선 구도",
    );
    fireEvent.click(screen.getByTestId(`story-cut-export-armature-svg-btn-${firstCut.id}`));
    u3();

    // 4) StoryMovieLiveStage
    const timeline: StoryMovieTimelineState = {
      aspectRatio: "16:9",
      globalSubtitles: [],
      clips: [
        {
          id: "ml-1",
          sourceCutId: firstCut.id,
          labelKo: "1컷",
          durationSec: 0.8,
          speed: 1,
          reversed: false,
          fadeIn: false,
          fadeOut: false,
          cameraMotion: "static",
          sfxPresetId: "rain",
          cutSubtitleKo: "들리니?",
        },
      ],
    };
    const { unmount: u4 } = render(
      <StoryMovieLiveStage
        projectTitle={doc.title}
        timeline={timeline}
        document={doc}
      />,
    );
    expect(screen.getByTestId("story-movie-ear-fatigue-badge").textContent).toContain("이어폰 청취 안전");
    fireEvent.click(screen.getByTestId("story-movie-export-earsafe-wav-btn"));
    fireEvent.click(screen.getByTestId("story-movie-export-earsafe-json-btn"));
    expect(wavSpy).toHaveBeenCalledTimes(1);
    expect(textSpy).toHaveBeenCalledTimes(3);
    u4();

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("pitch/ticking-clock-stakes-blueprint.json");
    expect(zipPaths).toContain("director/episode-golden-spiral-armatures.svg");
    expect(zipPaths).toContain("nle/episode-ear-fatigue-safety.json");

    const dir = resolve(import.meta.dirname ?? ".");
    const leafFiles = [
      "story-cut-subsurface-skin-scatter-filter.ts",
      "story-premise-ticking-clock-stakes-architect.ts",
      "story-cut-golden-spiral-armature-composer.ts",
      "StoryCutArmatureGuideBar.tsx",
      "story-movie-headphone-ear-fatigue-limiter.ts",
      "StoryMovieEarFatigueToolbar.tsx",
      "StoryCutRevisionDiffBar.tsx",
      "StoryPremiseToWebtoonBar.tsx",
      "StoryMovieLiveStage.tsx",
      "story-platform-submission-zip-catalog.ts",
    ];
    for (const file of leafFiles) {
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

    const previewSrc = readFileSync(resolve(dir, "StoryBeatVisualCutPreviewCard.tsx"), "utf8");
    expect(previewSrc.split("\n").length).toBeLessThanOrEqual(800);
    const selfSrc = readFileSync(
      resolve(dir, "story-atelier-sss-tickingclock-goldenarmature-earsafe.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
