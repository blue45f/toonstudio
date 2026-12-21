// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import * as c2paJumbfMod from "./story-c2pa-jumbf-manifest-packager";
import {
  auditEpisodeAuthorshipDisclosure,
  compileEpisodeC2paJumbfManifestBytes,
  computeRfc6962MerkleRootSha256,
  inspectC2paJumbfSuperbox,
} from "./story-c2pa-jumbf-manifest-packager";
import {
  analyzeAndAutoDuckTimelineDialogueMix,
  exportSidechainDuckingEnvelopeSvg,
} from "./story-itu-bs1770-dialogue-autoducker";
import * as layeredExportMod from "./story-motion-and-layered-export";
import * as movieAudioWavMod from "./story-movie-audio-wav";
import { buildMovieTimelineFromDocument } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  bakeCutDynamicActionLinesOnDevice,
  renderProceduralMangaFocusSpeedLinesRgba,
} from "./story-radial-focus-speedline-filter";
import {
  auditScriptSensoryModalities,
  enrichWhiteRoomSensoryStageDirections,
  exportSensoryModalityRadarSvg,
} from "./story-sensory-modality-cinematic-enricher";
import { StoryCompliancePreflightBadge } from "./StoryCompliancePreflightBadge";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryMovieBpmSyncBar } from "./StoryMovieBpmSyncBar";
import { StoryScriptDramaturgyCard } from "./StoryScriptDramaturgyCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 5감각 시네마틱 묘사 · 피사체 보호 G펜 집중선/속도선 · ITU-R BS.1770 대사 오토더킹 · C2PA JUMBF 출처 증명", () => {
  it("1) 5감각 시네마틱 감사기가 하얀 방 증후군(감각 공백 컷)을 검출하고 대사 원문 100% 보존 다감각 지문 보강 및 레이더(.svg)를 생성한다", () => {
    const bareScript = [
      "[컷 1] 주인공이 서 있다.",
      '이벨린: "오늘 안에 계약서를 확인해야 해요."',
      "[컷 2] 상대가 대답한다.",
      '카시안: "조건은 내가 먼저 들어 보지."',
      "[컷 3] 두 사람이 마주 본다.",
      '이벨린: "절대 후회하지 않을 거예요."',
    ].join("\n");

    const before = auditScriptSensoryModalities(bareScript, "webtoon");
    expect(before.cutCount).toBe(3);
    expect(before.whiteRoomCutNumbers).toEqual([1, 2, 3]);

    const enriched = enrichWhiteRoomSensoryStageDirections(bareScript, "webtoon");
    expect(enriched.enrichedCutCount).toBe(3);
    expect(enriched.afterReport.whiteRoomCutNumbers.length).toBe(0);
    expect(enriched.afterReport.immersionScore).toBeGreaterThan(before.immersionScore);
    expect(enriched.afterReport.normalizedShannonBalance).toBeGreaterThan(0.7);

    // 대사 원문 3줄 모두 한 글자도 변형 없이 100% 보존 검증
    expect(enriched.transformedScript).toContain('이벨린: "오늘 안에 계약서를 확인해야 해요."');
    expect(enriched.transformedScript).toContain('카시안: "조건은 내가 먼저 들어 보지."');
    expect(enriched.transformedScript).toContain('이벨린: "절대 후회하지 않을 거예요."');

    const radarSvg = exportSensoryModalityRadarSvg("로판 1화", enriched.afterReport);
    expect(radarSvg).toContain('data-generator="toonstudio-sensory-modality-svg"');
    expect(radarSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("2) G펜 방사형 집중선·운동 속도선 래스터 베이커가 피사체 초점 타원 내부를 100% 침범 0건으로 보호하면서 테이퍼드 먹선을 합성한다", () => {
    const w = 96;
    const h = 96;
    const pixels = new Uint8Array(w * h * 4).fill(244);
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
    // 좌측 피사체 실루엣 에지 주입
    for (let y = 30; y < 54; y += 1) {
      for (let x = 28; x < 44; x += 1) {
        const p = (y * w + x) * 4;
        pixels[p] = 45;
        pixels[p + 1] = 48;
        pixels[p + 2] = 56;
      }
    }

    const focusOut = renderProceduralMangaFocusSpeedLinesRgba(
      { width: w, height: h, pixels },
      { mode: "focus", cameraSide: "left", density: 1.1 },
    );
    expect(focusOut.centerSafeZoneClean).toBe(true);
    expect(focusOut.inkedPixelCount).toBeGreaterThan(150);
    expect(focusOut.focalCenterX).toBeLessThan(w * 0.5);

    const speedOut = renderProceduralMangaFocusSpeedLinesRgba(
      { width: w, height: h, pixels },
      { mode: "speed", cameraSide: "center", density: 1.1 },
    );
    expect(speedOut.centerSafeZoneClean).toBe(true);
    expect(speedOut.inkedPixelCount).toBeGreaterThan(120);

    const baseDoc = createPlotrDocumentFromTemplate("proj-speedline", "regression-hunter");
    const targetCutId = baseDoc.cuts[0]!.id;
    const bakedDoc = bakeCutDynamicActionLinesOnDevice(
      baseDoc,
      targetCutId,
      { width: w, height: h, pixels },
      { mode: "focus" },
    );
    const updatedCut = bakedDoc.cuts.find((c) => c.id === targetCutId)!;
    expect(updatedCut.generatedImage?.model).toBe("local-procedural-focus-speedlines");
    expect(updatedCut.generatedImage?.origin).toBe("rendered");
  });

  it("3) ITU-R BS.1770 룩어헤드 사이드체인 오토더커가 발화 구간의 강한 배경 효과음을 감쇠해 대사 명료도(SAR dB)를 개선한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-autoduck", "regression-hunter");
    const baseTimeline = buildMovieTimelineFromDocument(base, 4);
    const loudSfxTimeline = {
      ...baseTimeline,
      clips: baseTimeline.clips.slice(0, 3).map((clip, idx) => ({
        ...clip,
        durationSec: 2,
        sfxPresetId: idx === 1 ? ("impact" as const) : ("rain" as const),
        cutSubtitleKo:
          idx === 2 ? "" : "주인공: 지금 바로 게이트 봉인을 해제해야만 모두가 살아남을 수 있어!",
      })),
    };

    const mastered = analyzeAndAutoDuckTimelineDialogueMix(loudSfxTimeline, {
      sampleRate: 8_000,
      targetSarDb: 13.5,
      maxAttenuationDb: 11.5,
    });
    expect(mastered.duckedWavBytes.byteLength).toBeGreaterThan(44);
    expect(mastered.activeDialogueSec).toBeGreaterThan(1.2);
    expect(mastered.peakGainReductionDb).toBeGreaterThan(2.0);
    expect(mastered.afterSarDb).toBeGreaterThan(mastered.beforeSarDb);

    const svg = exportSidechainDuckingEnvelopeSvg(base.title, mastered);
    expect(svg).toContain('data-generator="toonstudio-sidechain-autoduck-svg"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("4) C2PA / ISO 19566-5 JUMBF 슈퍼박스 패키저가 RFC 6962 이진 머클 루트와 창작 출처 원장을 직렬화·역파싱 검증하고 마스터 ZIP에 수록한다", () => {
    const encoder = new TextEncoder();
    const rootA = computeRfc6962MerkleRootSha256([encoder.encode("cut-1"), encoder.encode("cut-2")]);
    const rootTampered = computeRfc6962MerkleRootSha256([encoder.encode("cut-1"), encoder.encode("cut-2-mod")]);
    expect(rootA).toMatch(/^[0-9a-f]{64}$/u);
    expect(rootA).not.toBe(rootTampered);

    const base = createPlotrDocumentFromTemplate("proj-c2pa-jumbf", "rofan");
    const mixedDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.slice(0, 3).map((cut, idx) => ({
        ...cut,
        generatedImage:
          idx === 0
            ? {
                dataUrl: "data:image/png;base64,iVBORw0KGgo=",
                width: 64,
                height: 64,
                model: "user-import",
                prompt: "",
                createdAtIso: "2026-01-01T00:00:00.000Z",
                inputFingerprint: "fp-human-1",
                origin: "imported",
              }
            : idx === 1
              ? {
                  dataUrl: "data:image/png;base64,iVBORw0KGgo=",
                  width: 64,
                  height: 64,
                  model: "local-cel-rimlight-bloom",
                  prompt: "rimlight",
                  createdAtIso: "2026-01-01T00:00:00.000Z",
                  inputFingerprint: "fp-render-2",
                  origin: "rendered",
                }
              : {
                  dataUrl: "data:image/png;base64,iVBORw0KGgo=",
                  width: 64,
                  height: 64,
                  model: "cloud-diffusion",
                  prompt: "banquet",
                  createdAtIso: "2026-01-01T00:00:00.000Z",
                  inputFingerprint: "fp-ai-3",
                  origin: "generated",
                },
      })),
    };

    const disclosure = auditEpisodeAuthorshipDisclosure(mixedDoc);
    expect(disclosure.humanImportedCount).toBe(1);
    expect(disclosure.proceduralRenderedCount).toBe(1);
    expect(disclosure.aiAssistedCount).toBe(1);
    expect(disclosure.humanAndProceduralPct).toBe(67);

    const compiled = compileEpisodeC2paJumbfManifestBytes(mixedDoc);
    const inspected = inspectC2paJumbfSuperbox(compiled.jumbfBytes);
    expect(inspected.valid).toBe(true);
    expect(inspected.hasC2paUuid).toBe(true);
    expect(inspected.merkleRootSha256).toBe(disclosure.merkleRootSha256);

    const masterZip = buildEpisodeSubmissionMasterZip(base, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("script/sensory-modality-radar.svg");
    expect(zipPaths).toContain("nle/dialogue-sidechain-autoduck.svg");
    expect(zipPaths).toContain("manifest/episode-provenance.c2pa.jumbf");
  });

  it("5) 실마운트 UI E2E에서 5감각 지문 보강·집중선 베이킹·대사 오토더킹(.wav/.svg)·C2PA(.jumbf) 출고와 전 모듈 450줄 위생을 통과한다", () => {
    const textSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);
    const wavSpy = vi.spyOn(movieAudioWavMod, "triggerStoryWavDownload").mockReturnValue(true);
    const jumbfSpy = vi.spyOn(c2paJumbfMod, "triggerStoryJumbfDownload").mockReturnValue(true);

    // 1) StoryScriptDramaturgyCard: 5감각 지문 보강 & 레이더(.svg)
    let scriptText = '[컷 1] 방 안.\n이벨린: "계약서를 보여 주세요."\n[컷 2] 테이블 앞.\n카시안: "직접 확인해 봐."';
    render(
      <StoryScriptDramaturgyCard
        rawScript={scriptText}
        format="webtoon"
        onApplyStructuredScript={(next) => {
          scriptText = next;
        }}
      />,
    );
    expect(screen.getByTestId("story-sensory-modality-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-enrich-sensory-directions-btn"));
    expect(auditScriptSensoryModalities(scriptText, "webtoon").whiteRoomCutNumbers.length).toBe(0);
    fireEvent.click(screen.getByTestId("story-export-sensory-radar-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/script-sensory-radar-webtoon\.svg$/u),
      expect.stringContaining("toonstudio-sensory-modality-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 2) StoryCutRevisionDiffBar: 집중선·속도선 펜터치 베이킹
    let liveDoc = createPlotrDocumentFromTemplate("proj-r26-ui", "rofan");
    const firstCut = liveDoc.cuts[0]!;
    const tinyBuf = {
      width: 48,
      height: 48,
      pixels: new Uint8Array(48 * 48 * 4).fill(240),
    };
    render(
      <StoryCutRevisionDiffBar
        document={liveDoc}
        cut={firstCut}
        onRunRasterEdit={(updater) => {
          liveDoc = updater(liveDoc, tinyBuf);
        }}
      />,
    );
    fireEvent.click(screen.getByTestId(`story-cut-bake-speedlines-btn-${firstCut.id}`));
    expect(liveDoc.cuts[0]!.generatedImage?.model).toBe("local-procedural-focus-speedlines");
    cleanup();

    // 3) StoryMovieBpmSyncBar: 대사 오토더킹(.wav) & 더킹 엔벨로프(.svg)
    const timeline = buildMovieTimelineFromDocument(liveDoc, 4);
    render(
      <StoryMovieBpmSyncBar
        document={liveDoc}
        timeline={timeline}
        safeBaseName="rofan-ep1"
        onApplyTimeline={() => undefined}
      />,
    );
    fireEvent.click(screen.getByTestId("story-movie-export-autoduck-wav-btn"));
    expect(wavSpy).toHaveBeenCalledWith(
      "rofan-ep1-dialogue-autoducked.wav",
      expect.any(Uint8Array),
    );
    fireEvent.click(screen.getByTestId("story-movie-export-autoduck-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "rofan-ep1-dialogue-autoduck.svg",
      expect.stringContaining("toonstudio-sidechain-autoduck-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 4) StoryCompliancePreflightBadge: 창작 출처 공시 배지 & C2PA(.jumbf) 다운로드
    render(
      <StoryCompliancePreflightBadge
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-c2pa-authorship-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-export-c2pa-jumbf-btn"));
    expect(jumbfSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-provenance\.c2pa\.jumbf$/u),
      expect.any(Uint8Array),
    );

    const auditedFiles450 = [
      "story-sensory-modality-cinematic-enricher.ts",
      "story-radial-focus-speedline-filter.ts",
      "story-itu-bs1770-dialogue-autoducker.ts",
      "story-c2pa-jumbf-manifest-packager.ts",
      "StoryScriptDramaturgyCard.tsx",
      "StoryCutRevisionDiffBar.tsx",
      "StoryMovieBpmSyncBar.tsx",
      "StoryCompliancePreflightBadge.tsx",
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
      resolve(__dirname, "story-atelier-sensory-speedline-autoduck-jumbf.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
