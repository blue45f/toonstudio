// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { auditCharacterConsistencyAcrossCuts } from "./story-beat-character-sheet-model";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrCharacterPalette, PlotrDocumentState } from "./story-beat-types";
import {
  auditCharacterLightingConstancy,
  exportCharacterLightingConstancySheetSvg,
  stabilizePaletteForNightAndSunsetConstancy,
} from "./story-character-lighting-constancy-matrix";
import {
  bakeCutHalftoneScreentoneOnDevice,
  renderMangaHalftoneScreentoneRgba,
} from "./story-halftone-screentone-rosette-filter";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  alignHelperToSerialPaywallHooks,
  exportFourEpisodeMiniArcBlueprintJson,
  planFourEpisodePaidPreviewArc,
} from "./story-multi-episode-arc-cliffhanger-planner";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  auditWebnovelMonologueDensity,
  exportWebnovelAdaptationDiffReportMd,
  externalizeInnerMonologueToVisualActing,
} from "./story-webnovel-monologue-externalizer";
import { PlotrScriptHelperDrawer } from "./StoryBeatScriptHelperDrawer";
import { StoryCharacterBibleCardItem } from "./StoryCharacterBibleCardItem";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryScriptDramaturgyCard } from "./StoryScriptDramaturgyCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 웹소설 내면 독백 외현화 · 4화 유료 미리보기 미니 아크 · 4조명 색채 항등성 · 45° 망점 스크린톤", () => {
  it("1) 웹소설 각색 압축기가 3문장 이상 내면 심리 캡션 벽을 적발하고 발화 대사 보존 조건으로 인서트 시각 연기 지문으로 분해한다", () => {
    const novelScript = [
      "[컷 1]",
      "이벨린은 차가운 황궁 회랑을 걸으며 어젯밤의 서약을 속으로 깊이 후회했다고 생각했다. 모든 귀족이 자신을 함정에 빠뜨리려 한다는 사실을 비로소 깨달았다. 이제는 누구에게도 약점을 보이지 않겠다고 마음속으로 굳게 다짐했다.",
      '이벨린: "오늘 회의는 제가 직접 주재하겠어요."',
    ].join("\n");

    const before = auditWebnovelMonologueDensity(novelScript, "webtoon");
    expect(before.captionWallBlockNumbers).toEqual([1]);
    expect(before.totalMentalVerbCount).toBeGreaterThanOrEqual(3);

    const ext = externalizeInnerMonologueToVisualActing(novelScript, "webtoon");
    expect(ext.externalizedBlockCount).toBe(1);
    expect(ext.transformedScript).toContain("[인서트 클로즈업:");
    expect(ext.transformedScript).toContain('이벨린: "오늘 회의는 제가 직접 주재하겠어요."');
    expect(ext.afterReport.captionWallBlockNumbers.length).toBe(0);
    expect(ext.afterReport.showDontTellScore).toBeGreaterThan(before.showDontTellScore);

    const md = exportWebnovelAdaptationDiffReportMd("1화", ext.transformedScript, "webtoon");
    expect(md).toContain("웹소설 원작 각색 압축 & 내면 독백 시각화 검수표");
  });

  it("2) 4화 유료 미리보기 미니 아크 플래너가 계단식 클리프행어 에스컬레이션(H1<H2<H3<H4)을 보장하고 절단 후크를 강화한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-miniarc", "rofan");
    const flatEndDoc: PlotrDocumentState = {
      ...base,
      helper: { ...base.helper, scope: "oneshot" },
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        orderIndex: idx,
        tensionScore: 54,
        panelType: "normal",
        foreshadowTag: undefined,
      })),
    };

    const before = planFourEpisodePaidPreviewArc(flatEndDoc);
    expect(before.escalationMonotonic).toBe(true);
    expect(before.needsPaywallHookBoost).toBe(true);

    const aligned = alignHelperToSerialPaywallHooks(flatEndDoc);
    expect(aligned.nextDocument.helper.scope).toBe("series-ep1");
    expect(aligned.afterReport.repurchaseMomentumScore).toBeGreaterThan(
      before.repurchaseMomentumScore,
    );

    const parsed = JSON.parse(exportFourEpisodeMiniArcBlueprintJson(aligned.nextDocument)) as {
      standard: string;
      episodes: unknown[];
    };
    expect(parsed.standard).toBe("ToonStudio-4Episode-PaidPreview-Arc");
    expect(parsed.episodes.length).toBe(4);
  });

  it("3) 캐릭터 4대 조명 색채 항등성 매트릭스가 심야 암부 뭉개짐 팔레트를 보정하고 순수 OKLCH 채색 지정표(.svg) 및 마스터 ZIP을 검증한다", () => {
    const muddyPalette: PlotrCharacterPalette = {
      hairOklch: "oklch(0.38 0.08 260)",
      eyeOklch: "oklch(0.62 0.16 240)",
      outfitOklch: "oklch(0.41 0.07 255)",
      presetLabelKo: "저대비 야간 테스트",
    };

    const before = auditCharacterLightingConstancy(muddyPalette);
    expect(before.constancyPassed).toBe(false);
    expect(before.muddyMoodIds.length).toBeGreaterThanOrEqual(1);

    const stabilized = stabilizePaletteForNightAndSunsetConstancy(muddyPalette);
    const after = auditCharacterLightingConstancy(stabilized);
    expect(after.constancyPassed).toBe(true);
    expect(after.minShadowDeltaL).toBeGreaterThanOrEqual(0.12);

    const doc = createPlotrDocumentFromTemplate("proj-r31-zip", "rofan");
    const leadProfile = auditCharacterConsistencyAcrossCuts(
      doc.assets,
      doc.cuts,
      doc.codexEntries,
    ).profiles[0]!;
    const svg = exportCharacterLightingConstancySheetSvg(leadProfile);
    expect(svg).toContain('data-generator="toonstudio-lighting-constancy-svg"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("bible/lead-lighting-constancy.svg");
    expect(zipPaths).toContain("schedule/four-episode-mini-arc.json");
    expect(zipPaths).toContain("script/webnovel-adaptation-audit.md");
  });

  it("4) 45° 무모아레 회전 AM 망점 스크린톤 커널이 먹선과 순백 하이라이트를 보호하면서 중간 음영만 망점화한다", () => {
    const w = 36;
    const h = 36;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        const val = x < 8 ? 22 : x > 28 ? 248 : 138;
        pixels[p] = val;
        pixels[p + 1] = val;
        pixels[p + 2] = val;
        pixels[p + 3] = 255;
      }
    }

    const res = renderMangaHalftoneScreentoneRgba(
      { width: w, height: h, pixels },
      { dotPitchPx: 4.5, screenAngleDeg: 45 },
    );
    expect(res.preservedInkPixels).toBeGreaterThanOrEqual(36 * 8);
    expect(res.cleanHighlightPixels).toBeGreaterThanOrEqual(36 * 7);
    expect(res.tonedMidtonePixels).toBeGreaterThan(400);

    const doc = createPlotrDocumentFromTemplate("proj-tone", "rofan");
    const baked = bakeCutHalftoneScreentoneOnDevice(doc, doc.cuts[0]!.id, {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-halftone-screentone-rosette");
  });

  it("5) 실마운트 UI E2E에서 내면 독백 변환·4화 미니 아크·4조명 채색표(.svg)·45° 망점 스크린톤과 전 모듈 450줄 위생을 통과한다", () => {
    const textSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);

    // 1) StoryScriptDramaturgyCard
    let rawScript = [
      "[컷 1]",
      "카시안은 성벽 아래를 내려다보며 이 전쟁이 함정이었다고 생각했다. 모든 퇴로가 이미 막혔음을 깨달았다. 끝까지 버텨야 한다고 마음속으로 다짐했다.",
      '카시안: "성문을 사수하라!"',
    ].join("\n");

    render(
      <StoryScriptDramaturgyCard
        rawScript={rawScript}
        format="webtoon"
        onApplyStructuredScript={(next) => {
          rawScript = next;
        }}
      />,
    );
    expect(screen.getByTestId("story-monologue-showdonttell-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-externalize-monologue-btn"));
    expect(rawScript).toContain("[인서트 클로즈업:");
    fireEvent.click(screen.getByTestId("story-export-monologue-audit-md-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "webnovel-adaptation-audit-webtoon.md",
      expect.stringContaining("내면 독백 시각화 검수표"),
      "text/markdown;charset=utf-8",
    );
    cleanup();

    // 2) PlotrScriptHelperDrawer
    let liveDoc: PlotrDocumentState = {
      ...createPlotrDocumentFromTemplate("proj-r31-ui", "rofan"),
    };
    liveDoc = {
      ...liveDoc,
      helper: { ...liveDoc.helper, scope: "oneshot" },
    };
    render(
      <PlotrScriptHelperDrawer
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
        onGenerateDraft={() => {}}
        onExtractCharacters={() => {}}
      />,
    );
    expect(screen.getByTestId("story-mini-arc-momentum-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-align-mini-arc-hooks-btn"));
    expect(liveDoc.helper.scope).toBe("series-ep1");
    fireEvent.click(screen.getByTestId("story-export-mini-arc-json-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-four-episode-arc\.season\.json$/u),
      expect.stringContaining("ToonStudio-4Episode-PaidPreview-Arc"),
      "application/json;charset=utf-8",
    );
    cleanup();

    // 3) StoryCharacterBibleCardItem
    const baseProfile = auditCharacterConsistencyAcrossCuts(
      liveDoc.assets,
      liveDoc.cuts,
      liveDoc.codexEntries,
    ).profiles[0]!;
    let currentPalette: PlotrCharacterPalette = {
      hairOklch: "oklch(0.39 0.08 260)",
      eyeOklch: "oklch(0.62 0.16 240)",
      outfitOklch: "oklch(0.41 0.07 255)",
      presetLabelKo: "야간 충돌 팔레트",
    };
    render(
      <StoryCharacterBibleCardItem
        profile={{ ...baseProfile, palette: currentPalette }}
        index={0}
        onSelectPalette={(_id, nextPal) => {
          currentPalette = nextPal;
        }}
        onSelectExpression={() => {}}
        onChangeProp={() => {}}
        onChangeSilhouette={() => {}}
        onLockTurnaroundSheet={() => null}
      />,
    );
    expect(
      screen.getByTestId(`plotr-char-lighting-constancy-${baseProfile.assetId}`),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByTestId(`plotr-char-constancy-fix-btn-${baseProfile.assetId}`),
    );
    expect(auditCharacterLightingConstancy(currentPalette).constancyPassed).toBe(true);
    fireEvent.click(
      screen.getByTestId(`plotr-char-lighting-sheet-svg-btn-${baseProfile.assetId}`),
    );
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-lighting-constancy\.svg$/u),
      expect.stringContaining("toonstudio-lighting-constancy-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 4) StoryCutRevisionDiffBar
    const firstCut = liveDoc.cuts[0]!;
    render(
      <StoryCutRevisionDiffBar
        document={liveDoc}
        cut={firstCut}
        onRunRasterEdit={(updater) => {
          liveDoc = updater(liveDoc, {
            width: 20,
            height: 20,
            pixels: new Uint8Array(20 * 20 * 4).fill(140),
          });
        }}
      />,
    );
    fireEvent.click(screen.getByTestId(`story-cut-bake-screentone-btn-${firstCut.id}`));
    expect(liveDoc.cuts[0]!.generatedImage?.model).toBe("local-halftone-screentone-rosette");

    const auditedFiles450 = [
      "story-webnovel-monologue-externalizer.ts",
      "story-multi-episode-arc-cliffhanger-planner.ts",
      "story-character-lighting-constancy-matrix.ts",
      "story-halftone-screentone-rosette-filter.ts",
      "StoryScriptDramaturgyCard.tsx",
      "StoryBeatScriptHelperDrawer.tsx",
      "StoryCharacterBibleCardItem.tsx",
      "StoryCutRevisionDiffBar.tsx",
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
      resolve(__dirname, "story-atelier-monologue-miniarc-constancy-screentone.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
