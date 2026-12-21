// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoryCompliancePreflightBadge } from "./StoryCompliancePreflightBadge";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryMovieLipSyncExportButtons } from "./StoryMovieVisemeMonitorBadge";
import { StoryVisualFormatCards } from "./StoryVisualFormatCards";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditPublicPreviewSpoilerLeaks,
  exportPublicPreviewSpoilerAuditJson,
  shieldPublicPreviewSpoilerLeaks,
} from "./story-compliance-platform-badge-spoiler-auditor";
import {
  exportCoverTitleSafezoneBlueprintSvg,
  planCoverTitleTypographySafezone,
} from "./story-cover-title-typography-safezone-planner";
import {
  bakeCutMangaBetaFlashOnDevice,
  renderMangaBetaFlashRgba,
} from "./story-cut-manga-beta-flash-ink-filter";
import * as layeredExportMod from "./story-motion-and-layered-export";
import * as movieAudioWavMod from "./story-movie-audio-wav";
import {
  analyzeMovieHaasStereoStage,
  exportHaasStereoStageJson,
  synthesizeHaasPrecedenceStereoWavBytes,
} from "./story-movie-haas-precedence-stereo-stage";
import type { StoryMovieTimelineState } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: Manga Beta-Flash, Cover Title Safezone, Binaural Haas Stereo Stage & Public Preview Spoiler Shield", () => {
  it("1) renders tapered white flash needles & outer beta ink while protecting central focal core and linework", () => {
    const w = 48;
    const h = 48;
    const pixels = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      pixels[i * 4] = 172;
      pixels[i * 4 + 1] = 166;
      pixels[i * 4 + 2] = 158;
      pixels[i * 4 + 3] = 255;
    }
    const res = renderMangaBetaFlashRgba({ width: w, height: h, pixels });
    expect(res.protectedCorePixels).toBeGreaterThan(200);
    expect(res.betaInkPixels).toBeGreaterThan(200);
    expect(res.whiteFlashNeedlePixels).toBeGreaterThan(40);

    const centerIdx = (Math.floor(h * 0.46) * w + Math.floor(w * 0.5)) * 4;
    expect(res.buffer.pixels[centerIdx]).toBe(172);
  });

  it("2) computes balanced 2-line Hangul cover title safezone and 160px thumbnail stroke legibility", () => {
    const plan = planCoverTitleTypographySafezone("webtoon", "북부 대공저의 숨겨진 계약 신부");
    expect(plan.topLine.length).toBeGreaterThan(0);
    expect(plan.bottomLine.length).toBeGreaterThan(0);
    expect(plan.safeTitleTopPct).toBeGreaterThanOrEqual(60);
    expect(plan.safeTitleBottomPct).toBeLessThanOrEqual(90);
    expect(plan.estimatedStrokePxAt160Thumb).toBeGreaterThan(2.5);

    const svg = exportCoverTitleSafezoneBlueprintSvg("webtoon", "북부 대공저의 숨겨진 계약 신부");
    expect(svg).toContain('data-generator="toonstudio-cover-title-safezone-svg"');
    expect(svg).toContain("oklch(");
  });

  it("3) synthesizes true 2-channel stereo RIFF WAVE with Haas 8~18.5ms precedence delay & head-shadow ILD", () => {
    const timeline: StoryMovieTimelineState = {
      aspectRatio: "16:9",
      globalSubtitles: [],
      clips: [
        {
          id: "cl-1",
          sourceCutId: "cut-1",
          labelKo: "좌측 발화",
          durationSec: 0.6,
          speed: 1,
          reversed: false,
          fadeIn: false,
          fadeOut: false,
          cameraMotion: "static",
          sfxPresetId: "none",
          stereoPan: -0.7,
          cutSubtitleKo: "거기 멈춰!",
        },
        {
          id: "cl-2",
          sourceCutId: "cut-2",
          labelKo: "우측 응수",
          durationSec: 0.6,
          speed: 1,
          reversed: false,
          fadeIn: false,
          fadeOut: false,
          cameraMotion: "zoom-in",
          sfxPresetId: "none",
          stereoPan: 0.75,
          cutSubtitleKo: "늦었어.",
        },
      ],
    };

    const stage = analyzeMovieHaasStereoStage(timeline);
    expect(stage.spatializedClipCount).toBe(2);
    expect(stage.maxHaasDelayMs).toBeGreaterThanOrEqual(8);
    expect(stage.maxHaasDelayMs).toBeLessThanOrEqual(18.5);
    expect(stage.monoFoldDownCorrelation).toBeGreaterThanOrEqual(0.76);

    const synth = synthesizeHaasPrecedenceStereoWavBytes(timeline, undefined, 8_000);
    const view = new DataView(synth.wavBytes.buffer);
    expect(String.fromCharCode(...synth.wavBytes.slice(0, 4))).toBe("RIFF");
    expect(view.getUint16(22, true)).toBe(2); // 2-channel stereo
    expect(exportHaasStereoStageJson("하스 테스트", timeline)).toContain(
      "toonstudio.haas-precedence-stereo-stage/1.0",
    );
  });

  it("4) detects climax twist leaks in public preview window (logline & opening cuts) and shields them preserving dialogue", () => {
    const base = createPlotrDocumentFromTemplate("proj-spoiler", "thriller");
    const leaked: PlotrDocumentState = {
      ...base,
      helper: {
        ...base.helper,
        logline: "옥상 밀실에서 진범 집사의 배신이 드러나는 밤",
      },
      cuts: base.cuts.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              sceneTitle: "1컷: 흑막 집사의 미소",
              foreshadowTag: "진범의 열쇠",
            }
          : c,
      ),
    };

    const before = auditPublicPreviewSpoilerLeaks(leaked);
    expect(before.isSpoilerFree).toBe(false);
    expect(before.findings.length).toBeGreaterThanOrEqual(2);

    const originalDialogues = leaked.cuts.map((c) => c.dialogues);
    const shielded = shieldPublicPreviewSpoilerLeaks(leaked);
    expect(shielded.shieldedCount).toBeGreaterThanOrEqual(2);
    expect(shielded.afterReport.isSpoilerFree).toBe(true);
    expect(shielded.nextDocument.cuts.map((c) => c.dialogues)).toEqual(originalDialogues);
    expect(exportPublicPreviewSpoilerAuditJson(shielded.nextDocument)).toContain(
      "toonstudio.public-preview-spoiler-audit/1.0",
    );
  });

  it("5) mounts all 4 UI surfaces end-to-end, packs Master Submission ZIP entries, and enforces <= 450L hygiene", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);
    const wavSpy = vi
      .spyOn(movieAudioWavMod, "triggerStoryWavDownload")
      .mockReturnValue(true);

    let doc = createPlotrDocumentFromTemplate("proj-ui-k", "thriller");
    const firstCut = doc.cuts[0]!;
    const tinyBuf = {
      width: 24,
      height: 24,
      pixels: new Uint8Array(24 * 24 * 4).fill(180),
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
    fireEvent.click(screen.getByTestId(`story-cut-bake-beta-flash-btn-${firstCut.id}`));
    expect(doc.cuts[0]?.generatedImage?.model).toBe("local-manga-beta-flash");
    const bakedDirect = bakeCutMangaBetaFlashOnDevice(doc, firstCut.id, tinyBuf);
    expect(bakedDirect.cuts[0]?.renderReady).toBe(true);
    u1();

    // 2) StoryVisualFormatCards
    const { unmount: u2 } = render(
      <StoryVisualFormatCards
        activeFormat="webtoon"
        onSelectFormat={() => undefined}
        onSelectAudiencePreset={() => undefined}
      />,
    );
    expect(screen.getByTestId("story-cover-title-safezone-badge").textContent).toContain("로고 세이프");
    fireEvent.click(screen.getByTestId("story-export-title-safezone-svg-btn"));
    u2();

    // 3) StoryMovieLipSyncExportButtons (in StoryMovieVisemeMonitorBadge.tsx)
    const timeline: StoryMovieTimelineState = {
      aspectRatio: "16:9",
      globalSubtitles: [],
      clips: [
        {
          id: "mc-1",
          sourceCutId: firstCut.id,
          labelKo: "1컷",
          durationSec: 0.8,
          speed: 1,
          reversed: false,
          fadeIn: false,
          fadeOut: false,
          cameraMotion: "static",
          sfxPresetId: "none",
          stereoPan: -0.6,
          cutSubtitleKo: "누구냐!",
        },
      ],
    };
    const { unmount: u3 } = render(
      <StoryMovieLipSyncExportButtons
        projectTitle={doc.title}
        timeline={timeline}
        document={doc}
        totalSec={0.8}
      />,
    );
    expect(screen.getByTestId("story-movie-haas-stage-badge").textContent).toContain("하스 입체 정위");
    fireEvent.click(screen.getByTestId("story-movie-export-haas-stereo-wav-btn"));
    fireEvent.click(screen.getByTestId("story-movie-export-haas-stage-json-btn"));
    expect(wavSpy).toHaveBeenCalledTimes(1);
    u3();

    // 4) StoryCompliancePreflightBadge
    let spoilerDoc: PlotrDocumentState = {
      ...doc,
      helper: { ...doc.helper, logline: "진범이 밝혀지는 밤" },
      cuts: doc.cuts.map((c, idx) =>
        idx === 0 ? { ...c, sceneTitle: "흑막의 등장" } : c,
      ),
    };
    const { unmount: u4 } = render(
      <StoryCompliancePreflightBadge
        document={spoilerDoc}
        onUpdateDocument={(updater) => {
          spoilerDoc = updater(spoilerDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-spoiler-shield-badge").textContent).toContain("미리보기 스포일러 주의");
    fireEvent.click(screen.getByTestId("story-apply-spoiler-shield-btn"));
    fireEvent.click(screen.getByTestId("story-export-spoiler-audit-json-btn"));
    expect(auditPublicPreviewSpoilerLeaks(spoilerDoc).isSpoilerFree).toBe(true);
    expect(textSpy).toHaveBeenCalledTimes(3);
    u4();

    const masterZip = buildEpisodeSubmissionMasterZip(spoilerDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("pitch/cover-title-typography-safezone.svg");
    expect(zipPaths).toContain("nle/episode-haas-stereo-stage.json");
    expect(zipPaths).toContain("manifest/episode-spoiler-preview-audit.json");

    const dir = resolve(import.meta.dirname ?? ".");
    const auditedFiles = [
      "story-cut-manga-beta-flash-ink-filter.ts",
      "story-cover-title-typography-safezone-planner.ts",
      "story-movie-haas-precedence-stereo-stage.ts",
      "story-compliance-platform-badge-spoiler-auditor.ts",
      "StoryCutRevisionDiffBar.tsx",
      "StoryVisualFormatCards.tsx",
      "StoryMovieVisemeMonitorBadge.tsx",
      "StoryCompliancePreflightBadge.tsx",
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
      resolve(dir, "story-atelier-betaflash-titlesafe-haas-spoilershield.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
