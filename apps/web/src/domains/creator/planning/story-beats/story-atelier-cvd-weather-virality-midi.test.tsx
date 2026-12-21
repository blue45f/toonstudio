// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bakeCutAtmosphericWeatherOnDevice,
  renderAtmosphericWeatherParticlesRgba,
} from "./story-atmospheric-weather-particle-filter";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditEpisodeColorblindAccessibility,
  daltonizeConfusableCharacterSwatches,
  exportCvdDichromacyProofSheetSvg,
} from "./story-colorblind-cvd-accessibility-auditor";
import * as layeredExportMod from "./story-motion-and-layered-export";
import * as midiMod from "./story-movie-leitmotif-midi-composer";
import {
  compileMovieLeitmotifMidiBytes,
  inspectStandardMidiBytes,
  MIDI_TICKS_PER_QUARTER,
} from "./story-movie-leitmotif-midi-composer";
import { buildMovieTimelineFromDocument } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  exportCreatorPostscriptAndPollCardSvg,
  predictEpisodeCommentVirality,
  sharpenEndingForCommentDebate,
} from "./story-reader-engagement-comment-predictor";
import { StoryCompliancePreflightBadge } from "./StoryCompliancePreflightBadge";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryMovieBpmSyncBar } from "./StoryMovieBpmSyncBar";
import { StoryRetentionPaywallCard } from "./StoryRetentionPaywallCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 색각 배리어프리(CVD) · 3단 공기원근 기후 파티클 · 베댓 화력 예측/투표 카드 · 표준 MIDI 라이트모티프 스코어", () => {
  it("1) Viénot-Brettel-Mollon 이색형 색각 감사기가 등명도 적·녹 혼동 캐릭터 스워치를 적발하고 달토나이제이션 분리 및 .cvd.svg를 검증한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-cvd", "rofan");
    const chars = base.assets.filter((a) => a.category === "character");
    expect(chars.length).toBeGreaterThanOrEqual(2);

    // 적·녹색맹에서 동일 올리브톤으로 수렴하는 등명도 적색(Hue 28) vs 녹색(Hue 142) 스워치 주입
    const clashDoc: PlotrDocumentState = {
      ...base,
      assets: base.assets.map((asset) => {
        if (asset.id === chars[0]!.id) {
          const red = "oklch(0.62 0.16 28)";
          return {
            ...asset,
            swatchOklch: red,
            ...(asset.characterBible
              ? {
                  characterBible: {
                    ...asset.characterBible,
                    palette: { ...asset.characterBible.palette, outfitOklch: red },
                  },
                }
              : {}),
          };
        }
        if (asset.id === chars[1]!.id) {
          const green = "oklch(0.62 0.15 142)";
          return {
            ...asset,
            swatchOklch: green,
            ...(asset.characterBible
              ? {
                  characterBible: {
                    ...asset.characterBible,
                    palette: { ...asset.characterBible.palette, outfitOklch: green },
                  },
                }
              : {}),
          };
        }
        return asset;
      }),
    };

    const before = auditEpisodeColorblindAccessibility(clashDoc);
    expect(before.isCvdAccessible).toBe(false);
    expect(before.confusablePairs.length).toBeGreaterThanOrEqual(1);

    const fixed = daltonizeConfusableCharacterSwatches(clashDoc);
    expect(fixed.updatedCharacterCount).toBeGreaterThanOrEqual(2);
    expect(fixed.afterReport.isCvdAccessible).toBe(true);
    expect(fixed.afterReport.minPairwiseCvdDeltaE).toBeGreaterThanOrEqual(0.088);

    const svg = exportCvdDichromacyProofSheetSvg(fixed.nextDocument);
    expect(svg).toContain('data-generator="toonstudio-cvd-accessibility-svg"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("2) 3단 공기원근 기후 파티클 베이커가 중앙 얼굴 보호 타원 픽셀을 보존하면서 주변부에 빗줄기·꽃잎을 합성한다", () => {
    const w = 48;
    const h = 48;
    const pixels = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      pixels[i * 4] = 48;
      pixels[i * 4 + 1] = 54;
      pixels[i * 4 + 2] = 72;
      pixels[i * 4 + 3] = 255;
    }

    const res = renderAtmosphericWeatherParticlesRgba(
      { width: w, height: h, pixels },
      {
        preset: "rain-streaks",
        particleCount: 64,
        focalCenterXRatio: 0.5,
        focalCenterYRatio: 0.42,
      },
    );
    expect(res.compositedPixelCount).toBeGreaterThan(30);
    expect(res.faceProtectedRejects).toBeGreaterThan(0);

    // 정중앙 얼굴 초점 픽셀(24, 20)은 원본 색상 그대로 보존되어야 한다
    const centerOff = (20 * w + 24) * 4;
    expect(res.buffer.pixels[centerOff]).toBe(48);
    expect(res.buffer.pixels[centerOff + 1]).toBe(54);
    expect(res.buffer.pixels[centerOff + 2]).toBe(72);

    const doc = createPlotrDocumentFromTemplate("proj-weather", "rofan");
    const baked = bakeCutAtmosphericWeatherOnDevice(doc, doc.cuts[0]!.id, {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-atmospheric-weather-particles");
  });

  it("3) 댓글 화력 예측기가 평탄 엔딩을 대사 보존 조건으로 각성시키고 690px 작가의 말·투표 카드(.postscript.svg)를 생성한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-viral", "thriller");
    const flatDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        orderIndex: idx,
        tensionScore: 52,
        panelType: "normal",
        effectLine: "none",
        foreshadowTag: undefined,
      })),
    };

    const before = predictEpisodeCommentVirality(flatDoc);
    expect(before.needsEndingDebateHook).toBe(true);

    const sharpened = sharpenEndingForCommentDebate(flatDoc);
    expect(sharpened.afterReport.viralityScore).toBeGreaterThan(before.viralityScore);
    expect(sharpened.afterReport.needsEndingDebateHook).toBe(false);
    expect(sharpened.nextDocument.cuts.map((c) => c.dialogues)).toEqual(
      flatDoc.cuts.map((c) => c.dialogues),
    );

    const pollSvg = exportCreatorPostscriptAndPollCardSvg(
      sharpened.nextDocument,
      sharpened.afterReport,
    );
    expect(pollSvg).toContain('data-generator="toonstudio-creator-postscript-poll-svg"');
    expect(pollSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("4) 표준 MIDI(SMF Format 1) 라이트모티프 컴파일러가 3트랙 MThd/MTrk·컷 마커·Note-On/Off 대칭성과 마스터 ZIP 수록을 통과한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-midi", "regression-hunter");
    const timeline = buildMovieTimelineFromDocument(doc, 4);
    const midiBytes = compileMovieLeitmotifMidiBytes(timeline, { bpm: 128, document: doc });
    const parsed = inspectStandardMidiBytes(midiBytes);

    expect(parsed.format).toBe(1);
    expect(parsed.trackCount).toBe(3);
    expect(parsed.ticksPerQuarter).toBe(MIDI_TICKS_PER_QUARTER);
    expect(parsed.bpm).toBe(128);
    expect(parsed.markerLabels.length).toBe(timeline.clips.length);
    expect(parsed.balancedNotes).toBe(true);

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const paths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(paths).toContain("nle/episode-leitmotif-tempscore.mid");
    expect(paths).toContain("accessibility/cast-cvd-dichromacy-proof.svg");
    expect(paths).toContain("engagement/creator-postscript-poll-card.svg");
  });

  it("5) 실마운트 UI E2E에서 색각 배리어프리·기후 파티클·베댓 엔딩 각성·MIDI 스코어와 전 모듈 450줄 위생을 통과한다", () => {
    const textSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);
    const midiSpy = vi.spyOn(midiMod, "triggerStoryMidiDownload").mockReturnValue(true);

    let liveDoc: PlotrDocumentState = createPlotrDocumentFromTemplate("proj-r33-ui", "rofan");
    const chars = liveDoc.assets.filter((a) => a.category === "character");
    liveDoc = {
      ...liveDoc,
      assets: liveDoc.assets.map((a) =>
        a.id === chars[0]!.id
          ? {
              ...a,
              swatchOklch: "oklch(0.62 0.16 28)",
              ...(a.characterBible
                ? {
                    characterBible: {
                      ...a.characterBible,
                      palette: { ...a.characterBible.palette, outfitOklch: "oklch(0.62 0.16 28)" },
                    },
                  }
                : {}),
            }
          : a.id === chars[1]!.id
            ? {
                ...a,
                swatchOklch: "oklch(0.62 0.15 142)",
                ...(a.characterBible
                  ? {
                      characterBible: {
                        ...a.characterBible,
                        palette: {
                          ...a.characterBible.palette,
                          outfitOklch: "oklch(0.62 0.15 142)",
                        },
                      },
                    }
                  : {}),
              }
            : a,
      ),
    };

    // 1) StoryCompliancePreflightBadge
    render(
      <StoryCompliancePreflightBadge
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-cvd-accessibility-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-daltonize-cvd-palette-btn"));
    expect(auditEpisodeColorblindAccessibility(liveDoc).isCvdAccessible).toBe(true);
    fireEvent.click(screen.getByTestId("story-export-cvd-proof-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-cvd-dichromacy-proof\.cvd\.svg$/u),
      expect.stringContaining("toonstudio-cvd-accessibility-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 2) StoryCutRevisionDiffBar
    const firstCut = liveDoc.cuts[0]!;
    render(
      <StoryCutRevisionDiffBar
        document={liveDoc}
        cut={firstCut}
        onRunRasterEdit={(updater) => {
          liveDoc = updater(liveDoc, {
            width: 24,
            height: 24,
            pixels: new Uint8Array(24 * 24 * 4).fill(60),
          });
        }}
      />,
    );
    fireEvent.click(screen.getByTestId(`story-cut-bake-weather-particles-btn-${firstCut.id}`));
    expect(liveDoc.cuts[0]!.generatedImage?.model).toBe("local-atmospheric-weather-particles");
    cleanup();

    // 3) StoryRetentionPaywallCard
    render(
      <StoryRetentionPaywallCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-comment-virality-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-sharpen-ending-debate-btn"));
    expect(liveDoc.cuts[liveDoc.cuts.length - 1]!.panelType).toBe("eye-closeup");
    fireEvent.click(screen.getByTestId("story-export-postscript-poll-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-creator-postscript\.postscript\.svg$/u),
      expect.stringContaining("toonstudio-creator-postscript-poll-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 4) StoryMovieBpmSyncBar
    const timeline = buildMovieTimelineFromDocument(liveDoc, 4);
    render(
      <StoryMovieBpmSyncBar
        document={liveDoc}
        timeline={timeline}
        safeBaseName="ep1"
        onApplyTimeline={() => {}}
      />,
    );
    fireEvent.click(screen.getByTestId("story-movie-export-leitmotif-midi-btn"));
    expect(midiSpy).toHaveBeenCalledWith(
      "ep1-120bpm-leitmotif.mid",
      expect.any(Uint8Array),
    );

    const auditedFiles450 = [
      "story-colorblind-cvd-accessibility-auditor.ts",
      "story-atmospheric-weather-particle-filter.ts",
      "story-reader-engagement-comment-predictor.ts",
      "story-movie-leitmotif-midi-composer.ts",
      "StoryCompliancePreflightBadge.tsx",
      "StoryCutRevisionDiffBar.tsx",
      "StoryRetentionPaywallCard.tsx",
      "StoryMovieBpmSyncBar.tsx",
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
      resolve(__dirname, "story-atelier-cvd-weather-virality-midi.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
