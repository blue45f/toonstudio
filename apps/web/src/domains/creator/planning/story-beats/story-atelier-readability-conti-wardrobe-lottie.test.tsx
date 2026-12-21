// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SketchCutCandidate } from "../studio-sketch-storyboard";
import { auditCharacterConsistencyAcrossCuts } from "./story-beat-character-sheet-model";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import {
  auditCharacterWardrobeAndPropContinuity,
  exportCastWardrobeContinuityMatrixSvg,
  lockWardrobeAndPropContinuityAcrossCuts,
} from "./story-character-wardrobe-continuity-matrix";
import {
  exportContiBlueLineLayoutGridSvg,
  regularizeContiPanelGrid,
} from "./story-conti-panel-grid-regularizer";
import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";
import {
  analyzeKoreanReadabilityAndExposition,
  exportKoreanReadingPaceCueMarkdown,
  measureKoreanTextMoraicLoad,
  splitOverloadedDialogueIntoVisualBeats,
} from "./story-korean-readability-tempo-solver";
import * as layeredExportMod from "./story-motion-and-layered-export";
import { buildMovieTimelineFromDocument, updateMovieClip } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  buildSmpteRp219LeaderSlateSvg,
  compileMovieTimelineLottieJson,
  verifyLottieAnimationIntegrity,
} from "./story-smpte-bars-and-lottie-exporter";
import { PlotrCharacterConsistencySheet } from "./StoryBeatCharacterConsistencySheet";
import { StoryContiBoundaryPreview } from "./StoryContiBoundaryPreview";
import { StoryMovieBpmSyncBar } from "./StoryMovieBpmSyncBar";
import { StoryScriptDramaturgyCard } from "./StoryScriptDramaturgyCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 한국어 모라 정독 호흡 · 콘티 최소제곱 칸틀 규격화 · 의상/소품 2D 연속성 · Lottie v5.7 & SMPTE RP 219 리더", () => {
  it("1) 한국어 자모 음운 하중(무받침·단받침·겹받침)을 정밀 측정하고 대사 원문 100% 보존 조건으로 과밀 설명 대사를 시각 분할한다", () => {
    const bufOpen = new Float64Array(4);
    const bufSingle = new Float64Array(4);
    const bufDouble = new Float64Array(4);
    measureKoreanTextMoraicLoad("가나다", bufOpen, 0);
    measureKoreanTextMoraicLoad("강산길", bufSingle, 0);
    measureKoreanTextMoraicLoad("값삶닭", bufDouble, 0);

    expect(bufOpen[0]).toBe(3);
    expect(bufOpen[2]).toBeCloseTo(3.0, 2);
    expect(bufSingle[2]).toBeCloseTo(3.66, 2);
    expect(bufDouble[2]).toBeCloseTo(4.02, 2);

    const overloadedScript = [
      "[컷 1] 황실 서고의 촛불이 흔들린다.",
      '이벨린: "사실은 십 년 전 시계탑이 무너진 밤 북부 가문이 봉인석을 지하 금고에 숨겼어요. 알다시피 그 비밀 계약 때문에 우리가 아직도 이곳을 떠나지 못하는 거잖아요."',
      '카시안: "조용히 해."',
    ].join("\n");

    const before = analyzeKoreanReadabilityAndExposition(overloadedScript, "webtoon");
    expect(before.overloadedBalloonCount).toBe(1);
    expect(before.expositionDumpCount).toBe(1);
    expect(before.estimatedReadDurationSec).toBeGreaterThan(5);

    const splitRes = splitOverloadedDialogueIntoVisualBeats(overloadedScript, "webtoon");
    expect(splitRes.splitTurnCount).toBe(1);
    expect(splitRes.insertedBeatCount).toBeGreaterThanOrEqual(1);

    // 분할된 이벨린 대사를 다시 이어 붙이면 원문 어절이 한 글자도 손실 없이 일치해야 한다
    const evelynLines = splitRes.transformedScript
      .split("\n")
      .filter((l) => l.startsWith("이벨린:"))
      .map((l) => l.replace(/^이벨린:\s*"|"$/gu, ""))
      .join(" ");
    expect(evelynLines).toBe(
      "사실은 십 년 전 시계탑이 무너진 밤 북부 가문이 봉인석을 지하 금고에 숨겼어요. 알다시피 그 비밀 계약 때문에 우리가 아직도 이곳을 떠나지 못하는 거잖아요.",
    );

    const after = analyzeKoreanReadabilityAndExposition(splitRes.transformedScript, "webtoon");
    expect(after.overloadedBalloonCount).toBe(0);

    const cueMd = exportKoreanReadingPaceCueMarkdown("1화 서고", overloadedScript, "webtoon");
    expect(cueMd).toContain("한국어 음절·모라 식자 & 정독 호흡 큐시트");
    expect(cueMd).toContain("말풍선 과밀");

    const escapedCueMd = exportKoreanReadingPaceCueMarkdown(
      "특수문자 검수",
      '이벨린: "A\\B | C\\|D"',
      "webtoon",
    );
    expect(escapedCueMd).toContain("| 이벨린 |");
    expect(escapedCueMd).toContain("| A\\\\B \\| C\\\\\\|D |");
  });

  it("2) 손그림 콘티 최소제곱 칸틀 규격화 솔버가 들쭉날쭉하고 겹친 패널을 겹침 면적 0.0000·수평 레일 정렬로 보정하고 논포토 청색 원고지(.svg)를 생성한다", () => {
    const jitteryCuts: readonly SketchCutCandidate[] = [
      {
        id: "c1",
        order: 0,
        rect: { x: 0.062, y: 0.058, width: 0.45, height: 0.39 },
        inkRatio: 0.18,
        source: "auto",
      },
      {
        id: "c2",
        order: 1,
        // c1과 가로가 살짝 겹치고 상하단 y가 어긋난 우측 컷
        rect: { x: 0.485, y: 0.071, width: 0.455, height: 0.382 },
        inkRatio: 0.15,
        source: "auto",
      },
      {
        id: "c3",
        order: 2,
        // 1단과 세로로 미세하게 겹치는 2단 와이드 컷
        rect: { x: 0.048, y: 0.435, width: 0.892, height: 0.48 },
        inkRatio: 0.22,
        source: "auto",
      },
    ];

    const reg = regularizeContiPanelGrid(jitteryCuts, {
      outerMargin: 0.05,
      horiGutter: 0.024,
      vertGutter: 0.028,
    });

    expect(reg.rowCount).toBe(2);
    expect(reg.beforeOverlapRatio).toBeGreaterThan(0);
    expect(reg.afterOverlapRatio).toBe(0);
    expect(reg.afterEdgeJitterPct).toBeLessThan(reg.beforeEdgeJitterPct);

    // 같은 1단의 좌우 컷은 상단 y와 높이 height가 완벽히 일치하고 정확히 horiGutter만큼 떨어져야 한다
    const r0Left = reg.regularizedCuts[0]!.rect;
    const r0Right = reg.regularizedCuts[1]!.rect;
    expect(r0Left.y).toBeCloseTo(r0Right.y, 4);
    expect(r0Left.height).toBeCloseTo(r0Right.height, 4);
    expect(r0Right.x - (r0Left.x + r0Left.width)).toBeCloseTo(0.024, 3);

    const blueSvg = exportContiBlueLineLayoutGridSvg("1화 콘티 1쪽", jitteryCuts);
    expect(blueSvg).toContain('data-generator="toonstudio-conti-blueline-grid"');
    expect(blueSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("3) 등장인물×컷 2D 의상·소품 연속성 감사기가 돌발 환복·소품 증발·회상 복식 충돌을 모두 포착하고 원클릭 잠금으로 100% 복원한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-wardrobe", "rofan");
    const hero = base.assets.find((a) => a.category === "character")!;
    const propAsset =
      base.assets.find((a) => a.category === "prop") ?? {
        id: "prop-seal-watch",
        category: "prop" as const,
        name: "봉인 회중시계",
        visualNote: "은빛 시계",
        swatchOklch: "oklch(0.75 0.08 85)",
        costumeOrMaterial: "은",
      };
    const assets = base.assets.some((a) => a.id === propAsset.id)
      ? base.assets
      : [...base.assets, propAsset];

    const c0 = {
      ...base.cuts[0]!,
      id: "w-c1",
      sceneTitle: "1컷",
      locationName: "황실 시계탑",
      isFlashback: false,
      referencedAssetIds: [hero.id, propAsset.id],
      actionSummary: `${hero.name}이 ${propAsset.name}를 쥐고 선다.`,
      scenePrompt: `${hero.name}, 기본 드레스 차림`,
    };
    const c1 = {
      ...base.cuts[1]!,
      id: "w-c2",
      sceneTitle: "2컷",
      locationName: "황실 시계탑",
      isFlashback: false,
      // 같은 장소 연속 장면인데 소품 참조가 빠지고 환복 지문 없이 전투복/갑옷으로 돌발 변경!
      referencedAssetIds: [hero.id],
      actionSummary: `${hero.name}이 중무장 갑옷 차림으로 계단을 바라본다.`,
      scenePrompt: `${hero.name}, 풀플레이트 갑옷 착용`,
    };
    const c2 = {
      ...base.cuts[2]!,
      id: "w-c3",
      sceneTitle: "3컷",
      locationName: "황실 시계탑",
      // 3컷에서 다시 소품을 들고 있어 2컷 소품 증발이 확정됨 + 4컷은 회상 복식 미구분
      isFlashback: false,
      referencedAssetIds: [hero.id, propAsset.id],
      actionSummary: `${hero.name}이 ${propAsset.name}를 들어 올린다.`,
      scenePrompt: `${hero.name}, 기본 드레스 차림`,
    };
    const c3 = {
      ...base.cuts[0]!,
      id: "w-c4",
      orderIndex: 3,
      sceneTitle: "4컷",
      locationName: "어린 시절 정원",
      isFlashback: true,
      referencedAssetIds: [hero.id],
      actionSummary: `${hero.name}의 기억 속 정원.`,
      scenePrompt: `${hero.name}, 현재 시그니처 드레스`,
    };

    const driftedDoc = { ...base, assets, cuts: [c0, c1, c2, c3] };
    const before = auditCharacterWardrobeAndPropContinuity(driftedDoc);

    expect(before.anomalies.some((a) => a.kind === "abrupt-wardrobe-flip")).toBe(true);
    expect(before.anomalies.some((a) => a.kind === "dropped-prop-in-contiguous-scene")).toBe(true);
    expect(before.anomalies.some((a) => a.kind === "flashback-present-attire-clash")).toBe(true);
    expect(before.continuityScore).toBeLessThan(100);

    const locked = lockWardrobeAndPropContinuityAcrossCuts(driftedDoc);
    expect(locked.lockedCutCount).toBeGreaterThanOrEqual(2);
    expect(locked.restoredPropRefCount).toBeGreaterThanOrEqual(1);
    expect(locked.afterReport.anomalies.length).toBe(0);
    expect(locked.afterReport.continuityScore).toBe(100);
    expect(locked.nextDocument.cuts[1]!.referencedAssetIds).toContain(propAsset.id);

    const matrixSvg = exportCastWardrobeContinuityMatrixSvg(driftedDoc.title, locked.afterReport);
    expect(matrixSvg).toContain('data-generator="toonstudio-wardrobe-continuity-matrix"');
    expect(matrixSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("4) Bodymovin/Lottie v5.7.14 애니매틱 컴파일러와 SMPTE RP 219-1 리더 슬레이트가 스키마 검증과 마스터 ZIP 체크섬을 통과한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-lottie", "regression-hunter");
    let timeline = buildMovieTimelineFromDocument(doc, 4);
    timeline = updateMovieClip(timeline, timeline.clips[0]!.id, {
      cameraMotion: "zoom-in",
      fadeIn: true,
    });
    if (timeline.clips[1]) {
      timeline = updateMovieClip(timeline, timeline.clips[1].id, {
        cameraMotion: "shake",
        fadeOut: true,
      });
    }

    const lottieRaw = compileMovieTimelineLottieJson(doc.title, timeline, doc, {
      frameRate: 24,
      includeRasterAssets: false,
    });
    expect(lottieRaw).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const integrity = verifyLottieAnimationIntegrity(lottieRaw);
    expect(integrity.valid).toBe(true);
    expect(integrity.version).toBe("5.7.14");
    expect(integrity.frameRate).toBe(24);
    expect(integrity.layerCount).toBeGreaterThanOrEqual(timeline.clips.length);
    expect(integrity.keyframeCount).toBeGreaterThan(timeline.clips.length * 4);

    const slateSvg = buildSmpteRp219LeaderSlateSvg(doc.title, timeline, doc);
    expect(slateSvg).toContain('data-generator="toonstudio-smpte-rp219-slate"');
    expect(slateSvg).toContain("2-POP TC 00:59:58:00");
    expect(slateSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("web-motion/episode-animatic.lottie.json");
    expect(zipPaths).toContain("nle/smpte-rp219-leader-slate.svg");
    expect(zipPaths).toContain("bible/cast-wardrobe-continuity.svg");
  });

  it("5) 실마운트 UI E2E에서 모라 호흡 분할·콘티 청색 원고지·의상 연속성 잠금·Lottie/SMPTE 출고가 동작하고 전 모듈 줄 수·위생 가드레일을 통과한다", () => {
    const textDownloadSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    // 1) StoryScriptDramaturgyCard: 정독 호흡 배지, 과밀 대사 분할, 식자 호흡표(.md) 출고
    const heavyScript =
      '[컷 1] 서고.\n이벨린: "사실은 십 년 전 북부 성채에서 봉인석을 숨겼어요. 알다시피 그 계약 때문에 아무도 못 나가잖아요."';
    let appliedScript = "";
    render(
      <StoryScriptDramaturgyCard
        rawScript={heavyScript}
        format="webtoon"
        onApplyStructuredScript={(next) => {
          appliedScript = next;
        }}
      />,
    );
    expect(screen.getByTestId("story-readability-tempo-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-split-overloaded-dialogue-btn"));
    expect(appliedScript).toContain("이벨린:");
    fireEvent.click(screen.getByTestId("story-export-reading-pace-md-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      "script-reading-pace-webtoon.md",
      expect.stringContaining("정독 호흡 큐시트"),
      "text/markdown;charset=utf-8",
    );
    cleanup();

    // 2) StoryContiBoundaryPreview: 최소제곱 칸틀 규격화 & 논포토 청색 원고지(.svg) 출고
    const mockPage: HandDrawnContiPageDraft = {
      pageId: "page-1",
      fileName: "rough-p1.png",
      pageDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      width: 400,
      height: 600,
      grid: { width: 4, height: 4, data: new Uint8Array(16).fill(255) },
      sensitivity: 50,
      cuts: [
        { id: "k1", order: 0, rect: { x: 0.06, y: 0.06, width: 0.45, height: 0.4 }, inkRatio: 0.1, source: "auto" },
        { id: "k2", order: 1, rect: { x: 0.48, y: 0.08, width: 0.45, height: 0.39 }, inkRatio: 0.1, source: "auto" },
      ],
    };
    let regularizedOut: readonly SketchCutCandidate[] = [];
    render(
      <StoryContiBoundaryPreview
        page={mockPage}
        selectedCutId="k1"
        manuallyEdited={false}
        disabled={false}
        onRedetect={() => undefined}
        onSelectCut={() => undefined}
        onNudgeBoundary={() => undefined}
        onRegularizeCuts={(cuts) => {
          regularizedOut = cuts;
        }}
      />,
    );
    expect(screen.getByTestId("conti-grid-alignment-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("conti-regularize-grid-btn"));
    expect(regularizedOut.length).toBe(2);
    fireEvent.click(screen.getByTestId("conti-export-blueline-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      "page-1-blueline-grid.svg",
      expect.stringContaining("toonstudio-conti-blueline-grid"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 3) PlotrCharacterConsistencySheet: 의상 연속성 배지 & 매트릭스(.svg) 출고
    const doc = createPlotrDocumentFromTemplate("proj-r22-ui", "rofan");
    const drifted: typeof doc = {
      ...doc,
      cuts: Object.freeze(doc.cuts.map((c, idx) => (idx === 0 ? { ...c, isFlashback: true } : c))),
    };
    let updatedDoc: typeof doc = drifted;
    render(
      <PlotrCharacterConsistencySheet
        document={drifted}
        audit={auditCharacterConsistencyAcrossCuts(drifted.assets, drifted.cuts, drifted.codexEntries)}
        onUpdateDocument={(updater) => {
          updatedDoc = updater(updatedDoc);
        }}
      />,
    );
    expect(screen.getByTestId("plotr-wardrobe-continuity-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("plotr-lock-wardrobe-continuity-btn"));
    expect(auditCharacterWardrobeAndPropContinuity(updatedDoc).anomalies.length).toBe(0);
    fireEvent.click(screen.getByTestId("plotr-export-wardrobe-matrix-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-wardrobe-continuity\.svg$/u),
      expect.stringContaining("toonstudio-wardrobe-continuity-matrix"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 4) StoryMovieBpmSyncBar: Lottie(.lottie.json) & SMPTE 컬러바 리더(.svg) 출고
    const timeline = buildMovieTimelineFromDocument(doc, 4);
    render(
      <StoryMovieBpmSyncBar
        document={doc}
        timeline={timeline}
        safeBaseName="ep1"
        onApplyTimeline={() => undefined}
      />,
    );
    fireEvent.click(screen.getByTestId("story-movie-export-lottie-json-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      "ep1-animatic.lottie.json",
      expect.stringContaining('"5.7.14"'),
      "application/json;charset=utf-8",
    );
    fireEvent.click(screen.getByTestId("story-movie-export-smpte-slate-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      "ep1-smpte-rp219-slate.svg",
      expect.stringContaining("toonstudio-smpte-rp219-slate"),
      "image/svg+xml;charset=utf-8",
    );

    const auditedFiles450 = [
      "story-korean-readability-tempo-solver.ts",
      "story-conti-panel-grid-regularizer.ts",
      "story-character-wardrobe-continuity-matrix.ts",
      "story-smpte-bars-and-lottie-exporter.ts",
      "StoryScriptDramaturgyCard.tsx",
      "StoryContiBoundaryPreview.tsx",
      "StoryHandDrawnContiDrawer.tsx",
      "StoryBeatCharacterConsistencySheet.tsx",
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
      resolve(__dirname, "story-atelier-readability-conti-wardrobe-lottie.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
